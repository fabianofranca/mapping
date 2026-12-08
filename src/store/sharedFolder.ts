import { signal, type ReadonlySignal } from '@preact/signals';
import {
  SHARED_FORMAT_VERSION,
  SHARED_LINK_FORMAT,
  isValidSharedPath,
  normalizeSharedPath,
  parseSharedLinkText,
  planPeopleMove,
  serializeSharedLink,
  type Person,
  type PeopleMovePlan,
  type SharedLink,
} from '../model';
import { NO_PEOPLE, loadPeople, parsePersonFile } from '../storage/loadPeople';
import type {
  LocateSharedFolderResult,
  PickSharedFolderResult,
  ProjectFolderHandle,
  SharedFolderHandle,
  SharedFolders,
} from '../storage/sharedFolders';
import type { PeopleStorage, ProjectStorage } from '../storage/types';
import { reportError } from '../utils/report';
import { createPeopleStore, type PeopleStore } from './people';
import { createSerialQueue } from './serialQueue';
import type { CroppedPhoto } from '../storage/personPhoto';

// The session's shared folder (stage #4378, decisions 20 to 30): the project's declaration
// (`shared.json`), where this computer finds the folder and which people the session shows. The only
// writer of `shared.json` and of the shared folder's `people/` and marker is this module, inside the
// session (`session.shared`); no component writes to storage.
//
// The order of `setUp` is what keeps every profile safe: the copies reach the shared folder BEFORE
// the declaration is written, and the own files are deleted only AFTER the session uses the shared
// folder. A failure before the declaration leaves the project on its own people (what was copied
// stays in the shared folder; a retry matches it by id and changes nothing); a failure of a delete
// leaves the rest in `ownCount`, for `moveOwn` to finish. An unreadable own file is never touched.

export type SharedStatus =
  'none' | 'connected' | 'no-folder' | 'permission' | 'wrong-folder' | 'invalid';

export type SharedError =
  /** The project is read-only, or its storage cannot hold a declaration. */
  | 'read-only'
  /** There is no declaration (or it is not in the state the action needs). */
  | 'not-using'
  | 'invalid-path'
  | 'no-folder'
  | 'permission'
  /** The chosen folder is not the one the declaration names. */
  | 'wrong-folder'
  | 'cancelled'
  | 'not-connected'
  /** The marker of an empty folder could not be written. */
  | 'marker-failed'
  /** A copy or update into the shared folder failed: the own profiles stay where they are. */
  | 'move-failed'
  | 'link-failed';

export type SharedOutcome =
  | { readonly ok: true; readonly moved?: number }
  | { readonly ok: false; readonly error: SharedError };

/** The folder `setUp` uses: what `pick` found, or one this computer already knows by id. */
export type SetUpChoice =
  | Extract<PickSharedFolderResult, { status: 'shared' | 'empty' }>
  | { readonly status: 'known'; readonly id: string };

/** What the controller read when the project opened (decision 20). */
export interface SharedOpen {
  readonly link: SharedLink | null;
  /** The errors of an invalid `shared.json`; empty otherwise. */
  readonly errors: readonly string[];
  /** Where this computer found the folder; `null` without a valid declaration. */
  readonly located: LocateSharedFolderResult | null;
}

/** What `setUp` would do with a choice, for the person to read before confirming (decision 31). */
export interface MovePreview {
  /** The folder's own name. */
  readonly folderName: string;
  /** Own profiles that go to the shared folder as new ones. */
  readonly copy: number;
  /** Own profiles that update a team profile with the same email. */
  readonly update: number;
  /** Own profiles older than the team's, removed. */
  readonly drop: number;
  /** The path remembered for this folder on this computer, `null` for a folder it does not know. */
  readonly path: string | null;
}

export const NO_SHARED_OPEN: SharedOpen = { link: null, errors: [], located: null };

const fail = (error: SharedError): SharedOutcome => ({ ok: false, error });

// ---------------------------------------------------------------------------
// On open

interface OpenOptions {
  readonly readOnly: boolean;
  /** The project opened from a click: the permission may be asked in the same gesture (decision 28). */
  readonly fromClick: boolean;
}

async function readDeclaration(
  storage: ProjectStorage,
): Promise<{ link: SharedLink | null; errors: readonly string[] }> {
  let text: string | null;
  try {
    text = (await storage.readSharedLink?.()) ?? null;
  } catch (e) {
    reportError('shared.read', e);
    return { link: null, errors: [e instanceof Error ? e.message : String(e)] };
  }
  if (text === null) return { link: null, errors: [] };
  const parsed = parseSharedLinkText(text);
  return parsed.ok
    ? { link: parsed.link, errors: [] }
    : { link: null, errors: parsed.errors };
}

/** Locates the folder; from a click, a dropped permission is asked for again in the same gesture. */
async function locateFolder(
  folders: SharedFolders,
  id: string,
  fromClick: boolean,
): Promise<LocateSharedFolderResult> {
  const found = await folders.locate(id);
  if (found.status !== 'permission' || !fromClick) return found;
  try {
    if (await folders.request(id)) return folders.locate(id);
  } catch (e) {
    reportError('shared.request', e);
  }
  return found;
}

/**
 * Reads the declaration and finds the folder. Only for a folder project that is not read-only; the
 * zip, the local project and a read-only project have none (decisions 4 and 20). An invalid
 * declaration goes to Diagnostics (`shared.invalid`) and the project uses its own people.
 */
export async function readSharedOnOpen(
  storage: ProjectStorage,
  folders: SharedFolders,
  options: OpenOptions,
): Promise<SharedOpen> {
  if (options.readOnly || !storage.readSharedLink) return NO_SHARED_OPEN;
  const { link, errors } = await readDeclaration(storage);
  if (errors.length > 0) {
    reportError('shared.invalid', `shared.json: ${errors.join('; ')}`);
    return { link: null, errors, located: null };
  }
  if (!link) return NO_SHARED_OPEN;
  return {
    link,
    errors: [],
    located: await locateFolder(folders, link.id, options.fromClick),
  };
}

/** The storage the session's people store starts on, by what the open found. */
export function peopleSourceOf(
  open: SharedOpen,
  own: PeopleStorage,
  folders: SharedFolders,
): { storage: PeopleStorage | null; prefix: string; tracked: boolean } {
  if (!open.link) return { storage: own, prefix: '', tracked: true };
  if (open.located?.status !== 'ok') return { storage: null, prefix: '', tracked: true };
  return {
    storage: folders.peopleStorageOf(open.located.handle),
    prefix: open.link.path,
    tracked: false,
  };
}

// ---------------------------------------------------------------------------
// The store

export interface SharedFolder {
  /** The valid declaration, `null` without one (or an invalid one). */
  readonly link: ReadonlySignal<SharedLink | null>;
  readonly status: ReadonlySignal<SharedStatus>;
  /** The folder's own name while connected. */
  readonly folderName: ReadonlySignal<string | null>;
  /** The errors of an invalid `shared.json`. */
  readonly linkErrors: ReadonlySignal<readonly string[]>;
  /** Readable profiles still in the project's own `people/` while the shared folder is in use. */
  readonly ownCount: ReadonlySignal<number>;
  /** Is the shared folder in use (a valid declaration, connected or not)? */
  using(): boolean;
  /** `showDirectoryPicker` exists in this browser. */
  supported(): boolean;
  /**
   * Opens the picker (from a click) and tells what the person chose, in relation to the project
   * folder; keeps nothing. `cancelled` outside a folder project.
   */
  pick(): Promise<PickSharedFolderResult>;
  /** What `setUp` would move for `choice`, without changing anything; `null` if it cannot be read. */
  preview(choice: SetUpChoice): Promise<MovePreview | null>;
  setUp(choice: SetUpChoice, path: string): Promise<SharedOutcome>;
  /** Opens the picker (from a click) to connect the folder the declaration names. */
  connect(): Promise<SharedOutcome>;
  /** Asks for the permission again (from a click). */
  allow(): Promise<SharedOutcome>;
  setPath(path: string): Promise<SharedOutcome>;
  /** Steps b, c and g of `setUp` for the profiles that are still in the project's own `people/`. */
  moveOwn(): Promise<SharedOutcome>;
  stopUsing(): Promise<SharedOutcome>;
  /** The full check: rereads `shared.json` by stamp and re-resolves what changed (decision 29). */
  refresh(): Promise<void>;
  /** Waits for the actions in progress. */
  settled(): Promise<void>;
}

export interface SharedFolderOptions {
  readonly storage: ProjectStorage;
  /** The session's only people store. */
  readonly people: PeopleStore;
  readonly folders: SharedFolders;
  readonly open: SharedOpen;
  /** The project folder, as `pick` needs it; `null` outside a folder. */
  readonly projectFolder: () => ProjectFolderHandle | null;
  readonly readOnly: () => boolean;
  readonly now: () => string;
  readonly newId: () => string;
}

/** What the move writes to: the session's store, or a temporary one over the folder being set up. */
type MoveTarget = Pick<PeopleStore, 'adopt' | 'update' | 'setPhoto' | 'removePhoto'>;

function photoExtension(name: string): CroppedPhoto['extension'] {
  // A folder may hold a `png` too (`Person.photo`); the store only needs the extension of the name.
  return name.slice(name.lastIndexOf('.') + 1) as CroppedPhoto['extension'];
}

const isConnectedStatus = (status: SharedStatus) => status === 'connected';

/** The move plan; an own profile whose id is an unreadable shared file stays where it is. */
function planMove(
  own: readonly { readonly person: Person }[],
  team: readonly Person[],
  unreadable: readonly { readonly id: string }[],
): PeopleMovePlan {
  const blocked = new Set(unreadable.map((p) => p.id));
  const plan = planPeopleMove(
    own.map((o) => o.person),
    team,
  );
  return { ...plan, copy: plan.copy.filter((p) => !blocked.has(p.id)) };
}

export function createSharedFolder(options: SharedFolderOptions): SharedFolder {
  const { storage, people, folders } = options;
  const link = signal<SharedLink | null>(options.open.link);
  const linkErrors = signal<readonly string[]>(options.open.errors);
  const status = signal<SharedStatus>(statusOf(options.open));
  const folderName = signal<string | null>(null);
  const ownCount = signal(0);
  let handle: SharedFolderHandle | null = null;
  // The declaration the session last finished resolving: a resolve that failed halfway is not it.
  let resolved: { link: SharedLink | null; errors: readonly string[] } = {
    link: options.open.link,
    errors: options.open.errors,
  };
  // The stamp of `shared.json` the session last read or wrote (`undefined`: not read yet).
  let stamp: string | null | undefined;
  const enqueue = createSerialQueue();

  if (options.open.located?.status === 'ok') {
    handle = options.open.located.handle;
    folderName.value = handle.name;
  }

  // --- Reading the own people ---------------------------------------------------

  /** The readable own profiles, without reporting the unreadable ones again. */
  const readOwn = async (): Promise<Array<{ person: Person; text: string }>> => {
    const found: Array<{ person: Person; text: string }> = [];
    let ids: readonly string[];
    try {
      ids = (await storage.listPeople?.()) ?? [];
    } catch (e) {
      reportError('shared.own', e);
      return found;
    }
    for (const id of ids) {
      try {
        const text = await storage.readPerson?.(id);
        if (text === null || text === undefined) continue;
        const parsed = parsePersonFile(id, text, null);
        if (parsed.ok) found.push({ person: parsed.person, text });
      } catch (e) {
        reportError('shared.own', e);
      }
    }
    return found;
  };

  const countOwn = async () => {
    ownCount.value = isConnectedStatus(status.peek()) ? (await readOwn()).length : 0;
  };

  // --- Resolving the declaration -------------------------------------------------

  const switchToOwn = async () => {
    handle = null;
    folderName.value = null;
    await people.switchTo(storage, await loadPeople(storage));
    ownCount.value = 0;
  };

  const switchToShared = async (found: SharedFolderHandle, declared: SharedLink) => {
    handle = found;
    folderName.value = found.name;
    const shared = folders.peopleStorageOf(found);
    await people.switchTo(shared, await loadPeople(shared, declared.path), {
      prefix: declared.path,
      tracked: false,
    });
  };

  /** Points the session at the declaration `next` (or at none), finding the folder again. */
  const resolve = async (next: SharedLink | null, errors: readonly string[]) => {
    link.value = next;
    linkErrors.value = errors;
    if (next === null) {
      status.value = errors.length > 0 ? 'invalid' : 'none';
      await switchToOwn();
      resolved = { link: next, errors };
      return;
    }
    const located = await folders.locate(next.id);
    if (located.status === 'ok') {
      status.value = 'connected';
      await switchToShared(located.handle, next);
    } else {
      status.value = located.status;
      handle = null;
      folderName.value = null;
      await people.switchTo(null, NO_PEOPLE);
    }
    await countOwn();
    resolved = { link: next, errors };
  };

  const stampNow = async (): Promise<string | null> => {
    try {
      return (await storage.stampSharedLink?.()) ?? null;
    } catch (e) {
      reportError('shared.stamp', e);
      return null;
    }
  };

  const writeLink = async (next: SharedLink): Promise<boolean> => {
    try {
      await storage.writeSharedLink!(serializeSharedLink(next));
    } catch (e) {
      reportError('shared.write', e);
      return false;
    }
    stamp = await stampNow();
    return true;
  };

  const refused = (): SharedOutcome | null =>
    options.readOnly() || !storage.writeSharedLink ? fail('read-only') : null;

  // --- The move (decisions 15, 23 and 24) -----------------------------------------

  const readOwnPhoto = async (person: Person): Promise<Blob | null | 'error'> => {
    if (person.photo === null) return null;
    try {
      return (await storage.readPersonPhoto?.(person.photo)) ?? null;
    } catch (e) {
      reportError('shared.photo', e);
      return 'error';
    }
  };

  const copyOne = async (target: MoveTarget, person: Person): Promise<boolean> => {
    const photo = await readOwnPhoto(person);
    if (photo === 'error') return false;
    // A photo the own folder names but does not have: the profile goes without it, so the person
    // file never names a missing photo.
    const out = await target.adopt(
      photo === null ? { ...person, photo: null } : person,
      photo,
    );
    return out.ok;
  };

  /** The team profile takes the own fields and photo; an email another team profile has is left out. */
  const updateOne = async (
    target: MoveTarget,
    own: Person,
    team: Person,
  ): Promise<boolean> => {
    const patch = { name: own.name, email: own.email, role: own.role, color: own.color };
    let out = await target.update(team.id, patch);
    if (!out.ok && out.error === 'person-email-taken') {
      out = await target.update(team.id, { ...patch, email: team.email });
    }
    if (!out.ok) return false;
    if (own.photo === null)
      return (team.photo === null ? { ok: true } : await target.removePhoto(team.id)).ok;
    const photo = await readOwnPhoto(own);
    if (photo === 'error' || photo === null) return photo === null;
    return (
      await target.setPhoto(team.id, {
        data: photo,
        extension: photoExtension(own.photo),
      })
    ).ok;
  };

  /** Copies and updates into the shared folder; `false` at the first failure (nothing is deleted). */
  const sendToShared = async (
    target: MoveTarget,
    plan: PeopleMovePlan,
  ): Promise<boolean> => {
    for (const person of plan.copy) {
      if (!(await copyOne(target, person))) return false;
    }
    for (const { own, team } of plan.update) {
      if (!(await updateOne(target, own, team))) return false;
    }
    return true;
  };

  const deleteOne = async (person: Person) => {
    try {
      await storage.removePerson?.(person.id);
      if (person.photo !== null) await storage.removePersonPhoto?.(person.photo);
    } catch (e) {
      // What stays is counted in `ownCount`, for `moveOwn` to finish.
      reportError('shared.delete', e);
    }
  };

  /** The moved and the dropped own profiles leave the project's `people/` (person file, then photo). */
  const deleteMoved = async (plan: PeopleMovePlan) => {
    const gone = [
      ...plan.copy,
      ...plan.update.map((m) => m.own),
      ...plan.drop.map((m) => m.own),
    ];
    for (const person of gone) await deleteOne(person);
  };

  const movedCount = (plan: PeopleMovePlan) =>
    plan.copy.length + plan.update.length + plan.drop.length;

  // --- Actions ----------------------------------------------------------------------

  /** Resolves the folder of a choice: its marker is written when it is an `empty` one. */
  const folderOf = async (
    choice: SetUpChoice,
  ): Promise<{ id: string; found: SharedFolderHandle } | SharedOutcome> => {
    if (choice.status === 'shared') return { id: choice.id, found: choice.handle };
    if (choice.status === 'known') {
      const located = await folders.locate(choice.id);
      return located.status === 'ok'
        ? { id: choice.id, found: located.handle }
        : fail(located.status);
    }
    const id = options.newId();
    try {
      await folders.makeShared(choice.handle, id, options.now());
    } catch (e) {
      reportError('shared.marker', e);
      return fail('marker-failed');
    }
    return { id, found: choice.handle };
  };

  const setUpNow = async (
    choice: SetUpChoice,
    rawPath: string,
  ): Promise<SharedOutcome> => {
    const refusal = refused();
    if (refusal) return refusal;
    if (!isValidSharedPath(rawPath)) return fail('invalid-path');
    const path = normalizeSharedPath(rawPath);
    const opened = await folderOf(choice);
    if ('ok' in opened) return opened;
    const { id, found } = opened;
    const declared: SharedLink = {
      format: SHARED_LINK_FORMAT,
      formatVersion: SHARED_FORMAT_VERSION,
      id,
      path,
    };
    const shared = folders.peopleStorageOf(found);
    // Read for the plan only: `switchToShared` reads it again and records the problems.
    const team = await loadPeople(shared, path, false);
    const plan = planMove(
      await readOwn(),
      team.people.map((t) => t.person),
      team.problems,
    );
    // The copies go to the shared folder through a store of their own: `session.people` still shows
    // the project's people until the declaration is written.
    const target = createPeopleStore({
      storage: shared,
      initial: team,
      now: options.now,
      tracked: false,
    });
    const sent = await sendToShared(target, plan);
    await target.settled();
    target.dispose();
    if (!sent) return fail('move-failed');
    if (!(await writeLink(declared))) return fail('link-failed');
    await folders.remember(id, found, path);
    link.value = declared;
    linkErrors.value = [];
    status.value = 'connected';
    await switchToShared(found, declared);
    await deleteMoved(plan);
    await countOwn();
    return { ok: true, moved: movedCount(plan) };
  };

  const previewNow = async (choice: SetUpChoice): Promise<MovePreview | null> => {
    let found: SharedFolderHandle;
    let id: string | null = null;
    if (choice.status === 'known') {
      const located = await folders.locate(choice.id);
      if (located.status !== 'ok') return null;
      found = located.handle;
      id = choice.id;
    } else {
      found = choice.handle;
      id = choice.status === 'shared' ? choice.id : null;
    }
    const remembered =
      id === null ? undefined : (await folders.known()).find((k) => k.id === id);
    const team =
      choice.status === 'empty'
        ? NO_PEOPLE
        : await loadPeople(folders.peopleStorageOf(found), remembered?.path ?? '', false);
    const plan = planMove(
      await readOwn(),
      team.people.map((t) => t.person),
      team.problems,
    );
    return {
      folderName: found.name,
      copy: plan.copy.length,
      update: plan.update.length,
      drop: plan.drop.length,
      path: remembered?.path ?? null,
    };
  };

  const moveOwnNow = async (): Promise<SharedOutcome> => {
    const refusal = refused();
    if (refusal) return refusal;
    if (!isConnectedStatus(status.peek())) return fail('not-connected');
    await people.scan();
    const plan = planMove(await readOwn(), people.list.value, people.problems.value);
    if (!(await sendToShared(people, plan))) {
      await countOwn();
      return fail('move-failed');
    }
    await deleteMoved(plan);
    await countOwn();
    return { ok: true, moved: movedCount(plan) };
  };

  const stopUsingNow = async (): Promise<SharedOutcome> => {
    const refusal = refused();
    if (refusal) return refusal;
    if (status.peek() === 'none') return fail('not-using');
    try {
      await storage.removeSharedLink!();
    } catch (e) {
      reportError('shared.remove', e);
      return fail('link-failed');
    }
    stamp = await stampNow();
    await resolve(null, []);
    return { ok: true };
  };

  const setPathNow = async (rawPath: string): Promise<SharedOutcome> => {
    const refusal = refused();
    if (refusal) return refusal;
    const current = link.peek();
    if (!current) return fail('not-using');
    if (!isValidSharedPath(rawPath)) return fail('invalid-path');
    const next: SharedLink = { ...current, path: normalizeSharedPath(rawPath) };
    if (!(await writeLink(next))) return fail('link-failed');
    link.value = next;
    resolved = { link: next, errors: [] };
    people.setPrefix(next.path);
    // Only a folder this session holds can be remembered with the new path.
    if (handle) await folders.remember(next.id, handle, next.path);
    return { ok: true };
  };

  // The picker and the permission request need the click's user activation: they start in the click,
  // before the queue, and only what follows them waits its turn.
  const connectNow = async (
    current: SharedLink,
    pending: Promise<PickSharedFolderResult>,
  ): Promise<SharedOutcome> => {
    const picked = await pending;
    if (picked.status === 'cancelled') return fail('cancelled');
    if (picked.status !== 'shared' || picked.id !== current.id)
      return fail('wrong-folder');
    await folders.remember(current.id, picked.handle, current.path);
    await resolve(current, []);
    return { ok: true };
  };

  const allowNow = async (
    current: SharedLink,
    pending: Promise<boolean>,
  ): Promise<SharedOutcome> => {
    const granted = await pending;
    if (!granted) return fail('permission');
    await resolve(current, []);
    return { ok: true };
  };

  const sameDeclaration = (
    next: SharedLink | null,
    errors: readonly string[],
  ): boolean => {
    const current = resolved.link;
    const sameErrors = errors.join('\n') === resolved.errors.join('\n');
    if (!sameErrors) return false;
    if (next === null || current === null) return next === current;
    return next.id === current.id && next.path === current.path;
  };

  const refreshNow = async () => {
    if (options.readOnly() || !storage.stampSharedLink) return;
    const seen = await stampNow();
    if (seen === stamp) return;
    const read = await readDeclaration(storage);
    if (!sameDeclaration(read.link, read.errors)) {
      if (read.errors.length > 0)
        reportError('shared.invalid', `shared.json: ${read.errors.join('; ')}`);
      await resolve(read.link, read.errors);
    }
    // Only a check that went through is remembered: a failed one is tried again.
    stamp = seen;
  };

  // The profiles still in the project's own `people/`, counted once the session is up.
  void enqueue(async () => {
    stamp = await stampNow();
    await countOwn();
  });

  return {
    link,
    status,
    folderName,
    linkErrors,
    ownCount,
    using: () => link.peek() !== null,
    supported: () => folders.supported(),
    pick() {
      const project = options.projectFolder();
      return project ? folders.pick(project) : Promise.resolve({ status: 'cancelled' });
    },
    preview: (choice) => enqueue(() => previewNow(choice)),
    setUp: (choice, path) => enqueue(() => setUpNow(choice, path)),
    connect() {
      const current = link.peek();
      if (!current) return Promise.resolve(fail('not-using'));
      const project = options.projectFolder();
      if (!project) return Promise.resolve(fail('read-only'));
      const pending = folders.pick(project);
      return enqueue(() => connectNow(current, pending));
    },
    allow() {
      const current = link.peek();
      if (!current || status.peek() !== 'permission')
        return Promise.resolve(fail('not-using'));
      const pending = folders.request(current.id).catch((e: unknown) => {
        reportError('shared.request', e);
        return false;
      });
      return enqueue(() => allowNow(current, pending));
    },
    setPath: (path) => enqueue(() => setPathNow(path)),
    moveOwn: () => enqueue(moveOwnNow),
    stopUsing: () => enqueue(stopUsingNow),
    refresh: () => enqueue(refreshNow),
    settled: () => enqueue(() => Promise.resolve()),
  };
}

function statusOf(open: SharedOpen): SharedStatus {
  if (open.errors.length > 0) return 'invalid';
  if (!open.link) return 'none';
  const located = open.located;
  if (!located) return 'no-folder';
  return located.status === 'ok' ? 'connected' : located.status;
}
