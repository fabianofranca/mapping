import { quotedName } from '../model/quotedName';
import { batch, effect, signal, type ReadonlySignal } from '@preact/signals';
import {
  canReplaceImage,
  imageFileNames,
  isSameAspect,
  isTextPackageFile,
  packageDirOf,
  packageSpecNameOf,
  readRevision,
  serialize,
  iconPackFiles,
  specFiles,
  toLibraryFiles,
  uniqueImageFile,
  type PeopleLookup,
  type Perspective,
  type Project,
  type SpecComponents,
} from '../model';
import {
  AUTOSAVE_DELAY_MS,
  createAutoSaver,
  type FlushResult,
  type SaveStatus,
} from '../storage/autosave';
import type { CopyRef, CopySnapshot } from '../model/copySnapshot';
import type { CrossProjectNeed } from '../model/crossProjectPaste';
import type { PasteTarget } from '../model/pasteItems';
import type { PreparedImage } from '../storage/imageImport';
import type { LocalPerspectiveStore } from '../storage/localPerspectives';
import { type FolderCalls, type FolderOp } from '../storage/folderCalls';
import { loadProject, type LoadProjectResult } from '../storage/loadProject';
import { FOLDER_CONCURRENCY } from '../storage/folderConcurrency';
import {
  libraryIssuesOf,
  loadLibraryIssues,
  packageEntriesOf,
  readSpecPackage,
  type AppLibraryIssue,
  type LibraryIssues,
} from '../storage/specPackage';
import type { LoadedProposals } from '../storage/loadProposals';
import { loadPeople, type LoadedPeople } from '../storage/loadPeople';
import type { LoadedThreads } from '../storage/loadThreads';
import { backupFileName, imageMimeType, type ProjectStorage } from '../storage/types';
import type { ProjectFiles } from '../storage/zip';
import { mapLimit } from '../utils/mapLimit';
import { reportError } from '../utils/report';
import {
  createComponentLibrary,
  withCachedPackages,
  type ComponentLibrary,
} from './componentLibrary';
import { libraryInputFiles } from './packageValidation';
import { createProjectCatalogs, type ProjectCatalogs } from './projectCatalogs';
import { createLayoutHook } from './layoutHook';
import { memoizedTextMeasurer, textMeasurer } from './textMeasure';
import {
  createProjectStore,
  type ActionResult,
  type ProjectStore,
  type StoreErrorCode,
} from './history';
import {
  attachLocalSync,
  carryLocalPerspectives,
  mergeLocalPerspectives,
} from './localPerspectiveSync';
import { createPageState, type PageState } from './pages';
import { createPerspectiveActions, type PerspectiveActions } from './perspectiveActions';
import {
  createPerspectiveState,
  fileProject,
  type PerspectiveState,
} from './perspectives';
import {
  createProjectActions,
  type ProjectActions,
  type SpecPackageFiles,
} from './project';
import { createProposalActions, type ProposalActions } from './proposalActions';
import { createProposalStore, type ProposalStore } from './proposals';
import { createProjectIdentity, identity, type ProjectIdentity } from './identity';
import { createThreadActions, type ThreadActions } from './threadActions';
import { createPeopleStore, type PeopleStore } from './people';
import { peopleLookup } from './peopleLookup';
import {
  NO_SHARED_OPEN,
  createSharedFolder,
  peopleSourceOf,
  type SharedFolder,
  type SharedOpen,
} from './sharedFolder';
import {
  sharedFolders as appSharedFolders,
  type ProjectFolderHandle,
  type SharedFolders,
} from '../storage/sharedFolders';
import { createThreadStore, type ThreadStore } from './threads';

// The session is the only writer of the `mapping.json` of an open project and the only place that reads it
// once open (ESLint rule in `eslint.config.js`; design in `docs/ARCHITECTURE.md`,
// "Session and saving"). Saving, the check for external changes, reload and the conflict decision
// are jobs of ONE queue (the `AutoSaver`'s): they never cross.

/**
 * An empty `mapping.json` at the moment of saving means someone is writing (an editor that truncates and
 * then writes): the save waits `EMPTY_RETRY_DELAY_MS` and rereads, up to `EMPTY_RETRY_ATTEMPTS`
 * times, before giving up with `EmptyMappingError`. The tests use these constants with a
 * fake clock.
 */
export const EMPTY_RETRY_ATTEMPTS = 4;
export const EMPTY_RETRY_DELAY_MS = AUTOSAVE_DELAY_MS;

export interface SessionOptions {
  readonly storage: ProjectStorage;
  readonly project: Project;
  readonly readOnly?: boolean;
  /**
   * Whether the session keeps per-device memory in this browser: the open perspective
   * (`mapping.openPerspective`), the open page (`mapping.openPage`) and the review resume and "seen"
   * (`mapping.reviewResume`). Default `true`. The History view's snapshot sessions (stage #3219) pass
   * `false`: they read none of it and write none of it, so the open project's memory is untouched.
   */
  readonly remember?: boolean;
  /** Reads and normalizes an image chosen by the user (see `storage/imageImport`). */
  readonly prepareImage: (file: File) => Promise<PreparedImage>;
  /**
   * Something in this project changed in this session's storage: it wrote the `mapping.json` with
   * content that has not yet left in a downloaded zip (`noteExported`), or wrote a `proposal.json`.
   */
  readonly onChanged?: () => void;
  /**
   * The project was migrated from an old schema: `text` is the original `mapping.json`,
   * kept with `writeBackup` before the first save (which overwrites it).
   */
  readonly migratedFrom?: { readonly version: number; readonly text: string };
  /**
   * The `mapping.json` as it was read from storage. With it, any difference between the
   * file and what the session knows counts as an external change, even without changing `revision`
   * (someone edited the JSON by hand). Without it, only the `revision` is checked.
   */
  readonly loadedText?: string;
  /**
   * Library packages applied to the project **in memory** on open (the notes library of the
   * migrated projects, ME3): `options.project` already cites them, but the disk does not have them yet. They go
   * into the session cache and the first save writes `specs/<id>/` together with the `mapping.json`
   * (and with the migration backup). The files come without the specialization's, which lives in the project.
   */
  readonly stagedPackages?: readonly {
    readonly spec: { readonly id: string; readonly version: number };
    readonly files: ReadonlyMap<string, string | Blob>;
  }[];
  /**
   * Package folders (`specs/<dir>`) of the loaded project that `options.project` no longer cites (the
   * built-in notes library changed its id, stage #3136): the first save removes them with the
   * `mapping.json`, as removing a specialization does.
   */
  readonly supersededPackageDirs?: readonly string[];
  /** The change proposals read from storage on open (see `loadProposals`). */
  readonly proposals?: LoadedProposals;
  /** The conversations read from storage on open (see `loadThreads`). */
  readonly threads?: LoadedThreads;
  /**
   * `threads` already includes `comments/resolved/` (default: yes, `loadThreads` reads both folders). Whoever
   * opens reading only `comments/` passes `false`: the resolved ones come on request (`threads.loadResolved`).
   */
  readonly threadsResolvedLoaded?: boolean;
  /**
   * The people read on open (see `loadPeople`): from the shared folder when `sharedFolder` says the
   * project uses a connected one, else from the project's own `people/`.
   */
  readonly people?: LoadedPeople;
  /**
   * The project's shared folder as the controller found it on open (stage #4378, decision 20):
   * ignored by a read-only project. Without it the project has none.
   */
  readonly sharedFolder?: {
    readonly open: SharedOpen;
    /** The shared folders of this computer; default the app's. */
    readonly folders?: SharedFolders;
    /** The project folder, for `session.shared.connect()`'s picker; `null` outside a folder. */
    readonly projectFolder?: ProjectFolderHandle | null;
  };
  /**
   * The "Only me" perspectives (stage #659): `store` is this browser's IndexedDB (`null` without it:
   * the option is unavailable) and `initial` is what it had for this `project.id`. They go into the
   * in-memory project on open, reconciled; the `mapping.json` never carries them.
   */
  readonly localPerspectives?: {
    readonly store: LocalPerspectiveStore | null;
    readonly initial: readonly Perspective[];
  };
  /** Library issues read on open (see `loadProject`); without them, none. */
  readonly libraryIssues?: LibraryIssues;
  /**
   * The folder's call counter (`storage/folderCalls`), the same one that wraps the root of
   * `storage`: the session measures saving, deciding, applying and checking with it. Without it
   * (local project, zip, tests), nothing is measured.
   */
  readonly folderCalls?: FolderCalls | null;
  /**
   * Image files replaced or added from outside (when reloading the project or when
   * checking the files): whoever holds the bitmaps discards them to load again.
   */
  readonly onImagesChanged?: (paths: readonly string[]) => void;
  readonly autosaveDelay?: number;
  readonly now?: () => string;
  readonly newId?: () => string;
}

export interface AddImagesResult {
  readonly added: readonly string[];
  /** Names of the files that could not be read or written. */
  readonly failed: readonly string[];
}

/** The progress line of a paste that copies image files (`paste.progress`: "Copying images {current} of {total}…"). */
export interface PasteProgress {
  readonly current: number;
  readonly total: number;
}

/**
 * Why a paste or a duplicate pasted nothing: the store's refusal (`read-only`, `principal-only`, or the model's
 * `locked`, `rect-out-of-image`, `image-overlap`, `spec-missing`…), `image-missing` (a file of the copy could not be
 * read) or `failed` (a file could not be written; the cause is in Diagnostics).
 */
/** `source-missing`: the project a copy came from cannot be opened (stage #3869, decision 2; raised when opening the source). */
export type PasteError = StoreErrorCode | 'image-missing' | 'source-missing' | 'failed';

/** The roots a paste or a duplicate created, or why nothing was pasted. */
export type PasteOutcome =
  | { readonly ok: true; readonly value: readonly CopyRef[] }
  | {
      readonly ok: false;
      readonly error: PasteError;
      /** What the target lacks, when a paste from another project was refused for it (the toast names it). */
      readonly need?: CrossProjectNeed;
    };

/**
 * Where a paste from another project reads the original image files (stage #3869, decision 2): read-only, and never
 * the target's own storage. `null`: the file cannot be read. The app builds it from the source project's storage.
 */
export interface CopySource {
  readImage(path: string): Promise<Blob | null>;
}

export interface AspectChange {
  readonly from: { readonly width: number; readonly height: number };
  readonly to: { readonly width: number; readonly height: number };
}

/** `locked`: the image (or a marking of it) is locked and the new file would change the geometry. */
export type ReplaceImageResult = 'replaced' | 'cancelled' | 'failed' | 'locked';

export interface AddImagesOptions {
  /** Canvas point where the center of each image should end up (nearest free space). */
  readonly center?: { readonly x: number; readonly y: number };
}

/**
 * The save was refused because the `mapping.json` changed from outside (another process, such as the
 * MCP server, or a text editor) since the session read or wrote it.
 */
export class ExternalChangeError extends Error {
  constructor() {
    super('mapping.json changed outside the app');
    this.name = 'ExternalChangeError';
  }
}

/**
 * The `mapping.json` stayed empty through all the save attempts: someone truncated it and
 * did not finish writing (a tool that died midway, a synchronizer). The save gives up;
 * the person resolves it by exporting, deleting the file from outside, or through the conflict dialog that the
 * check opens ("Keep mine" writes over it).
 */
export class EmptyMappingError extends Error {
  constructor() {
    super('mapping.json is empty on disk');
    this.name = 'EmptyMappingError';
  }
}

/** There is an external change waiting for the user's decision ("Project changed outside the app" dialog). */
export interface ExternalConflict {
  /** "Reload" failed (file gone or unreadable): the decision stays pending. */
  readonly reloadFailed: boolean;
}

/**
 * `unchanged`: nothing changed from outside (or the file is unreadable for a moment). `reloaded`: the
 * project was reloaded from disk. `conflict`: it changed from outside with the save in error (there is a
 * pending change that does not reach the disk on its own): it opened the `conflict`. `busy`: there is a gesture in
 * progress, or a save scheduled (debounce) or queued and not yet started
 * (`saveStatus === 'saving'` when the check runs): it checks the file itself before
 * saving. A check requested during a save in progress is a job behind it: it runs
 * afterwards and answers with what it finds (`unchanged` if the file is what the session wrote).
 */
export type SyncResult = 'unchanged' | 'reloaded' | 'conflict' | 'busy';

/**
 * Why `adoptProject` did not adopt: `read-only` (locked project or newer format), `busy` (a gesture in
 * progress, or the session closed), `conflict` (the file changed from outside: nothing was written and the
 * conflict dialog opens), `write-failed` (the storage refused the write; the error goes to Diagnostics).
 */
export type AdoptProjectError = 'read-only' | 'busy' | 'conflict' | 'write-failed';

/** `suspend` refuses `busy` with a gesture in progress, a save in error, the conflict dialog open or a closed session. */
export type SuspendResult =
  { readonly ok: true } | { readonly ok: false; readonly error: 'busy' };

export type AdoptProjectResult =
  | { readonly ok: true; readonly revision: number }
  | { readonly ok: false; readonly error: AdoptProjectError };

export interface CollectedFiles extends ProjectFiles {
  /** Images of the project whose file is not in storage (they stay out of the zip). */
  readonly missingImages: readonly string[];
  /**
   * What goes in the zip is also in storage. `false` with the save in error: the zip carries
   * the committed project (it is the rescue), but the disk does not have it yet.
   */
  readonly saved: boolean;
  /**
   * The committed project that went into the zip. Whoever delivers the file (the download or the
   * share that succeeded) passes it to `noteExported`; generating the zip is not exporting.
   */
  readonly snapshot: Project;
}

/** An open project: store with undo/redo tied to storage. */
export interface ProjectSession {
  readonly storage: ProjectStorage;
  /** Keeps per-device memory in this browser (`SessionOptions.remember`); `false` in a History view. */
  readonly remember: boolean;
  /** Calls and time of the last operation of each kind in the folder; `null` outside a folder. */
  readonly folderCalls: FolderCalls | null;
  readonly store: ProjectStore;
  readonly actions: ProjectActions;
  /** The project's change proposals (stage 4): list, issues, notices and folder check. */
  readonly proposals: ProposalStore;
  /** Decide, annotate and apply the accepted ones: the only actions that change a proposal. */
  readonly proposalActions: ProposalActions;
  /**
   * Anchored conversations of the project (Comments stage): list, issues and check of
   * `comments/`. They live outside the `mapping.json`: they do not enter undo.
   */
  readonly threads: ThreadStore;
  /**
   * The project's people (`people/`, stage #4146): the only one that writes them. It reads and
   * writes nothing without the storage's people methods, and refuses writes when read-only.
   */
  readonly people: PeopleStore;
  /**
   * The people's names for the drawings (stage #4149, `src/store/peopleLookup.ts`): normalized email → current name,
   * over the people and the conversations' authors. The canvas, the layout, the Proposed view and the previews read it.
   */
  readonly peopleLookup: ReadonlySignal<PeopleLookup>;
  /**
   * The project's shared folder (stage #4378): the declaration (`shared.json`), where this computer
   * finds the folder and the actions that set it up, move the own profiles and stop using it. The
   * only writer of `shared.json` and of the shared folder. `session.people` follows it.
   */
  readonly shared: SharedFolder;
  /**
   * Who signs in this project (stage #4146, decisions 12 and 13): the chosen person, else the
   * Settings identity in a project without people, else nobody. The conversations read it.
   */
  readonly who: ProjectIdentity;
  /** Open, append, resolve, reopen and delete: the only actions that change a conversation. */
  readonly threadActions: ThreadActions;
  /**
   * The open perspective and the rest of the perspectives state (stage #659): UI state, kept
   * in this browser by `project.id`; switching perspective does not enter undo.
   */
  readonly perspective: PerspectiveState;
  /**
   * The open page and the page counts (stage #883): UI state, kept in this browser by `project.id`;
   * switching page does not enter undo. What the actions create lands on it.
   */
  readonly page: PageState;
  /** Create, rename, duplicate, delete, send roots, hidden layers and Who sees. */
  readonly perspectiveActions: PerspectiveActions;
  readonly saveStatus: ReadonlySignal<SaveStatus>;
  /**
   * Issues (levels 1 and 2 of the validator) of the package of each specialization applied in a folder,
   * by id. UI state, not project state: read on open, on reload and after a
   * save touches `specs/<id>/`; it never blocks opening nor changes `pendingSave`.
   */
  readonly libraryIssues: ReadonlySignal<LibraryIssues>;
  /**
   * Components and fonts of the applied specializations (Library stage, B3): in-memory state
   * of the session, never of the project. Reads `specs/<id>/` and the package copies not yet written.
   */
  readonly components: ComponentLibrary;
  /**
   * Catalogs (component pages) of the applied packages, built on demand by the
   * Catalog window (Library stage, B5). In-memory state, never of the project.
   */
  readonly catalogs: ProjectCatalogs;
  /** Source version, after the backup of the pre-migration original was written. */
  readonly backupSaved: ReadonlySignal<number | null>;
  /** External change that prevented a save; `null` when there is no pending decision. */
  readonly conflict: ReadonlySignal<ExternalConflict | null>;
  /** How many times the project was reloaded from disk (the interface adjusts the selection). */
  readonly reloads: ReadonlySignal<number>;
  /** Storage allows noticing external changes (today, only the folder). */
  readonly watchable: boolean;
  /**
   * Checks the `mapping.json` (and, with `images`, the image files), the `proposals/` folder
   * (proposals new, changed or deleted from outside: `proposals.notices`) and `comments/`
   * (conversations new, changed or deleted from outside; `resolved/` not, only on request). Without pending
   * local changes, reloads the project from disk if it changed from outside. With the save in
   * error (the pending change does not reach the disk), it does not reload: it opens the `conflict`. With a gesture in
   * progress, or a save scheduled or queued and not yet started, it returns `busy`. The
   * check is a job of the session queue (requested during a save, it runs after it);
   * concurrent calls are merged (one in progress and at most one waiting, with `images`
   * accumulated).
   */
  sync(options?: { readonly images?: boolean }): Promise<SyncResult>;
  /**
   * There is work in progress that the cycle check must not disturb: a save scheduled or
   * in progress, a gesture in progress, or a proposal decision, note or application queued or being
   * written. `useExternalChanges` postpones the cycle (not the focus) while this is true. With the save
   * in error it does not count (the check needs to open the conflict dialog).
   */
  busy(): boolean;
  /**
   * Decides the conflict: `reload` discards the local changes not yet written and loads the
   * file; `keep` writes mine over it, with the new revision. It never rejects: a read
   * failure becomes `conflict.reloadFailed` (on `reload`) or `saveStatus === 'error'` (on `keep`).
   */
  resolveConflict(choice: 'reload' | 'keep'): Promise<void>;
  /**
   * Makes `project` the session's project and writes it to `mapping.json` (git write, decision 27), in the
   * session's queue (after the saves already queued). It loads it as a reload does: the undo history and
   * the pending local changes are discarded and `reloads` ticks (the views keep their selection where it
   * still exists). The file is checked first like any save (`revision` and content): if it changed from
   * outside, nothing is written (`conflict`, and the conflict dialog opens). It writes `revision` = the
   * larger of (the file's revision + 1) and `project.revision`. The images and packages the project cites
   * must already be in the folder. Never rejects; refuses in a read-only session.
   */
  adoptProject(project: Project): Promise<AdoptProjectResult>;
  /**
   * Hands the project's files to a git switch (stage #5063, decision 16): flushes, then refuses `busy` with a
   * gesture in progress, a save in error or the conflict dialog open. Once suspended the editor is read-only,
   * every write job (the project, proposals, conversations, people) refuses `read-only` and the external-change
   * check does not run. The switch is then the second writer of `mapping.json` (decision 15), and the app opens
   * the project again; a switch that refuses or fails before writing gives the session back with `resume`.
   */
  suspend(): Promise<SuspendResult>;
  /** Undoes `suspend`. */
  resume(): void;
  /** The session is suspended for a switch. */
  readonly suspended: ReadonlySignal<boolean>;
  /** Imports the images: writes each file and adds it to the project (one undo entry each). */
  addImages(files: readonly File[], options?: AddImagesOptions): Promise<AddImagesResult>;
  /**
   * Replaces the image's file (or repoints a missing image) keeping the
   * markings. With a different aspect ratio, it asks first via `confirmAspectChange`.
   */
  replaceImage(
    containerId: string,
    file: File,
    confirmAspectChange: (change: AspectChange) => Promise<boolean>,
  ): Promise<ReplaceImageResult>;
  /**
   * Pastes the copy (stage #3249, decision 15): for each container it carries, reads the original file (also a deleted
   * container's, while the session keeps it), reserves a new unique name and writes the copy, reporting
   * `onProgress`; then the single store action pastes and the session saves at once. Any failure pastes nothing and
   * removes the files already written. The undo of a paste leaves its files to the orphan cleanup.
   * With `source` (stage #3869, decision 11) the copy came from another project: the session first checks what the
   * target lacks (a refusal writes no file and carries the `need`), reads each original through `source` instead of its
   * own storage, and pastes with `foreign: true`.
   */
  pasteItems(
    snapshot: CopySnapshot,
    target: PasteTarget,
    onProgress?: (progress: PasteProgress) => void,
    source?: CopySource,
  ): Promise<PasteOutcome>;
  /** Duplicates the items beside themselves (decision 12), copying the image files of the containers like `pasteItems`. */
  duplicateItems(
    refs: readonly CopyRef[],
    onProgress?: (progress: PasteProgress) => void,
  ): Promise<PasteOutcome>;
  readImage(path: string): Promise<Blob | null>;
  /**
   * Writes now whatever is pending (also serves as "try again") and says whether it wrote.
   * It joins the queue (waits for the save, check or reload in progress) and never rejects.
   * `ok: true` ⇔ the committed project as of the call is on disk; `ok: false` ⇔ the
   * pending change remains (`saveStatus === 'error'`), with the cause in `error` (`ExternalChangeError`
   * ⇔ `conflict` open). Whoever undoes a change after an `ok` (the compensation of applying
   * accepted ones) makes the session schedule the save of the restored project on its own.
   */
  flush(): Promise<FlushResult>;
  /**
   * The committed `mapping.json` (never a gesture's preview), the existing images, the copies
   * of `specs/`, the proposals (with the images awaiting acceptance) and the conversations
   * (open and resolved), for exporting.
   */
  collectFiles(): Promise<CollectedFiles>;
  /**
   * The zip with `snapshot` (from `collectFiles`) actually went out: writing that same content later
   * (the save in error that finally goes through) is not a change to export and does not call `onChanged`.
   * Without this call (the person cancelled the "Save as"), the save counts as a change.
   */
  noteExported(snapshot: Project): void;
  close(): Promise<void>;
}

/** The committed project: during a gesture, the one from its start (the preview is not written). */
function committedProject(store: ProjectStore): Project {
  const p = store.committed.peek();
  if (!p) throw new Error('session closed');
  return p;
}

function currentProject(store: ProjectStore): Project {
  const p = store.project.value;
  if (!p) throw new Error('session closed');
  return p;
}

/** File name without folder separators. */
function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/]/g, '-').trim();
  return cleaned === '' ? 'imagem.jpg' : cleaned;
}

const reportCleanupFailure = (e: unknown) => reportError('session.cleanup', e);

/** The distinct image files of the containers, in order: the ones a paste copies once each. */
const distinctFiles = (
  containers: readonly { readonly file: string | null }[],
): string[] => [...new Set(containers.flatMap((c) => (c.file === null ? [] : [c.file])))];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Is the file exactly the serialization of the in-memory project? Only then does the project count as
 * "what the disk has" (`written`): a project that was migrated, repaired on open or written by another
 * program in a non-canonical format differs from the disk, and the first change needs to save.
 */
function sameAsDisk(project: Project, text: string | null | undefined): boolean {
  if (text === null || text === undefined) return false;
  return (
    serialize({ ...project, revision: readRevision(text) ?? project.revision }) === text
  );
}

/** The `icons/` files that `p` cites, with or without content. */
const citedPackFiles = (p: Project): Set<string> =>
  new Set((p.iconPacks ?? []).map((pack) => pack.file));

/**
 * The icon pack files the session tracks for `p` (file → text it wrote or knows; `null` = cited but not ours to
 * rewrite: the file was missing or invalid). The files of `previous` that `p` no longer cites stay as `null`, so
 * the next save removes them.
 */
function trackedPacks(
  p: Project,
  previous: Iterable<string> = [],
): Map<string, string | null> {
  const tracked = new Map<string, string | null>();
  for (const file of previous) tracked.set(file, null);
  for (const pack of p.iconPacks ?? []) tracked.set(pack.file, null);
  for (const [file, text] of iconPackFiles(p)) tracked.set(file, text);
  return tracked;
}

/** What the session knows about the `mapping.json` on disk (see `openSession`). */
interface DiskState {
  readonly revision: number;
  /** Text last read or written; `null` if the session does not know it. */
  readonly text: string | null;
  readonly lastModified: number | null;
}

/** What the session knows about a written `specs/<id>/` folder: the version and the specialization file. */
interface WrittenPackage {
  readonly key: string;
  /** The specialization file, relative to the folder (written by `specFiles`, not by the package). */
  readonly specRel: string;
}

/** A deferred write of a file, which records what it wrote when it finishes. */
type Job = () => Promise<void>;

/** A package that the save will write into `specs/<folder>/`. */
interface PlannedPackage {
  readonly spec: { readonly id: string; readonly file: string };
  readonly dir: string;
  readonly key: string;
  readonly have: WrittenPackage | undefined;
  readonly files: ReadonlyMap<string, string | Blob>;
}

const packageKey = (s: { readonly id: string; readonly version: number }): string =>
  `${s.id}@${s.version}`;

export function openSession(options: SessionOptions): ProjectSession {
  const { storage, prepareImage } = options;
  const stagedComponents = new WeakMap<
    ReadonlyMap<string, string | Blob>,
    SpecComponents
  >();
  const store = createProjectStore({
    now: options.now,
    // Authorship (stage #4196, decision 12): the effective identity at the time of each stamp; `who` is built below.
    author: () => who.effective.peek(),
    // Undo and redo never switch the page; the page state says where the change was.
    onStep: (step) => page.noteStep(step),
    // The continuous layout (stage #3136): the catalog and the fonts epoch are read at the time of use, as the
    // drawings do, so the layout measures with the measurer the drawing measures with. A library version whose
    // catalog has not loaded yet (an apply or update just committed) is read from the package in memory.
    layout: createLayoutHook({
      catalog: (after) =>
        withCachedPackages(
          components.catalog.peek(),
          after,
          (id, version) => packageCache.get(packageKey({ id, version })),
          stagedComponents,
        ),
      measure: () =>
        memoizedTextMeasurer(textMeasurer.peek(), components.fontsEpoch.peek()),
      // The people come further below; the layout reads their names at the time of use, as it does the catalog.
      people: () => peopleNames.peek(),
    }),
  });
  // The components are read further below (they need the package cache); the actions only ask for
  // the catalog at the time of use.
  const baseActions = createProjectActions(store, {
    newId: options.newId,
    components: () => components.catalog.peek(),
    people: () => peopleNames.peek(),
    perspective: () => perspective.openId(),
    page: () => page.openId(),
    onMoved: (pageId) => page.announceMoved(pageId),
    onArrival: (infos) => {
      // Accumulates: the notice of the first root in the queue stays after the second one is created.
      const roots = new Set(infos.map((info) => info.root));
      perspective.arrivals.value = [
        ...perspective.arrivals.peek().filter((info) => !roots.has(info.root)),
        ...infos,
      ];
    },
  });
  // The "Only me" ones live in memory together with the "For everyone" ones (`localIds` tells them apart); the
  // `mapping.json` is always `fileOf(project)`, without them.
  const localOption = options.localPerspectives;
  const localStore = localOption?.store ?? null;
  const joined = mergeLocalPerspectives(
    options.project,
    localOption?.initial ?? [],
    options.project,
  );
  store.load(joined.project, { readOnly: options.readOnly });
  const remember = options.remember ?? true;
  const perspective = createPerspectiveState({
    store,
    projectId: options.project.project.id,
    localAvailable: localStore !== null,
    localIds: joined.ids,
    remember,
  });
  const page = createPageState({
    store,
    projectId: options.project.project.id,
    perspectiveId: perspective.id,
    remember,
  });
  const localSync = attachLocalSync({
    store,
    state: perspective,
    localStore,
    projectId: options.project.project.id,
    initial: localOption?.initial ?? [],
  });
  const fileOf = (p: Project): Project => fileProject(p, perspective.localIds.peek());
  const now = options.now ?? (() => new Date().toISOString());
  /** Suspended for a git switch (decision 16): no write job runs and the external check stays quiet. */
  const suspended = signal(false);
  const proposals = createProposalStore({
    storage,
    initial: options.proposals,
    now,
    readOnly: () => suspended.peek(),
    onChanged: () => options.onChanged?.(),
  });
  const threads = createThreadStore({
    storage,
    readOnly: () => suspended.peek(),
    ...(options.threads === undefined ? {} : { initial: options.threads }),
    resolvedLoaded: options.threadsResolvedLoaded ?? options.threads !== undefined,
    onChanged: () => options.onChanged?.(),
  });
  // A read-only project ignores its `shared.json` (decision 4).
  const sharedOpen = options.readOnly
    ? NO_SHARED_OPEN
    : (options.sharedFolder?.open ?? NO_SHARED_OPEN);
  const sharedFolders = options.sharedFolder?.folders ?? appSharedFolders;
  const peopleSource = peopleSourceOf(sharedOpen, storage, sharedFolders);
  const people = createPeopleStore({
    storage: peopleSource.storage,
    ...(options.people === undefined ? {} : { initial: options.people }),
    prefix: peopleSource.prefix,
    tracked: peopleSource.tracked,
    readOnly: () => store.readOnly.peek(),
    now,
    ...(options.newId === undefined ? {} : { newId: options.newId }),
    onChanged: () => options.onChanged?.(),
  });
  // The people's names the drawings and the layout use (stage #4149): `@Name` for a mention, the names of a `person` field.
  const peopleNames = peopleLookup({ people: people.list, threads: threads.list });
  const shared = createSharedFolder({
    storage,
    people,
    folders: sharedFolders,
    open: sharedOpen,
    projectFolder: () => options.sharedFolder?.projectFolder ?? null,
    readOnly: () => store.readOnly.peek(),
    now,
    newId: options.newId ?? (() => crypto.randomUUID()),
  });

  const who = createProjectIdentity({
    projectId: options.project.project.id,
    remember,
    people: people.list,
    device: identity,
  });

  // Image files that the session knows are written and referenced.
  const stored = new Set(imageFileNames(options.project.containers));
  // Image files that the session wrote and that no written `mapping.json` cites yet: if
  // the project is reloaded from disk before a save cites them, they are orphans and go away.
  const pendingFiles = new Set<string>();
  // Paths already chosen for an image that is being imported or replaced and has not yet
  // been written: reserved in the same synchronous step as the choice, so two concurrent
  // imports never get the same name.
  const reservedFiles = new Set<string>();
  // Content of the images removed from storage, for undo to restore.
  // It only keeps files that some history snapshot still references.
  const trash = new Map<string, Blob>();
  // Copies of `specs/` written (path → text). The content lives in the project, so
  // undoing apply/remove specialization only needs to rewrite or delete.
  const writtenSpecs = specFiles(options.project);
  // Icon pack files (`icons/<id>.json`): file → text written or known; `null` = cited but not ours to rewrite
  // (missing or invalid file: the project has no content for it). The content lives in the project, like a spec's.
  const writtenPacks = trackedPacks(options.project);
  // Library packages (`specs/<id>/`): the written folder (folder → version) and, by
  // `id@version`, the in-memory content (without the specialization file, which lives in the project),
  // so that undo/redo of apply, update and remove can rewrite what `cleanUp` deleted.
  // Only the session keeps bytes; the base store never does.
  const writtenPackages = new Map<string, WrittenPackage>();
  const packageCache = new Map<string, Map<string, string | Blob>>();
  const libraryIssues = signal<LibraryIssues>(options.libraryIssues ?? new Map());
  const components = createComponentLibrary({
    project: store.committed,
    readText: async (path) => (await storage.readSpecFile(path))?.text() ?? null,
    readBytes: async (path) => (await storage.readSpecFile(path))?.arrayBuffer() ?? null,
    cached: (id, version) => packageCache.get(packageKey({ id, version })),
  });
  const catalogs = createProjectCatalogs({
    project: store.committed,
    // The session's in-memory copy (apply or update not yet written) takes precedence over the disk.
    read: async (owner) => {
      const dir = packageDirOf(owner.file);
      if (dir === null) return null;
      const cached = packageCache.get(packageKey(owner));
      if (cached) {
        const files = new Map(cached);
        const specText = specFiles(store.committed.peek() ?? options.project).get(
          owner.file,
        );
        if (specText !== undefined) files.set(owner.file.slice(dir.length + 1), specText);
        return libraryInputFiles(files);
      }
      const pkg = await readSpecPackage(storage, dir);
      return pkg === null ? null : toLibraryFiles(dir, pkg.entries);
    },
  });
  let packagesTouched = false;
  // Specializations whose package was written and not yet validated again: the validation runs
  // after the `mapping.json` and, if the save fails before, the request carries over to the next one.
  const libraryDirty = new Set<string>();
  const folderCalls = options.folderCalls ?? null;
  /** Measures `fn` on the folder's counter; without a counter, just runs it. */
  const measure = <T>(
    op: FolderOp | (() => FolderOp),
    fn: () => Promise<T>,
  ): Promise<T> => (folderCalls ? folderCalls.measure(op, fn) : fn());
  /** The save in progress wrote a library package (`library` instead of `save`). */
  let wrotePackage = false;
  // Package folders rewritten over an old version: they may have files that only the
  // old version had. They go away after the `mapping.json` is written (`sweepPackages`); the folder stays
  // here until the sweep succeeds, and each sweep recomputes what is left from the listing.
  const staleDirs = new Set<string>();
  const trackPackages = (p: Project) => {
    writtenPackages.clear();
    for (const s of p.specializations) {
      const dir = packageDirOf(s.file);
      if (dir !== null && s.spec) {
        writtenPackages.set(dir, {
          key: packageKey(s),
          specRel: s.file.slice(dir.length + 1),
        });
      }
    }
  };
  trackPackages(options.project);
  /** Keeps the package in the cache under `id@version`, without the specialization file. */
  const cachePackage = (
    spec: { readonly id: string; readonly version: number },
    files: SpecPackageFiles,
  ) => {
    const specName = packageSpecNameOf(files, spec.id);
    const copy = new Map<string, string | Blob>();
    for (const [path, data] of files) if (path !== specName) copy.set(path, data);
    packageCache.set(packageKey(spec), copy);
  };
  /** Runs the action with the package in the cache; a refused action leaves the cache as it was. */
  const withStagedPackage = <R extends { readonly ok: boolean }>(
    spec: { readonly id: string; readonly version: number },
    files: SpecPackageFiles | undefined,
    run: () => R,
  ): R => {
    if (files === undefined) return run();
    const key = packageKey(spec);
    const had = packageCache.get(key);
    cachePackage(spec, files);
    const result = run();
    if (!result.ok) {
      if (had === undefined) packageCache.delete(key);
      else packageCache.set(key, had);
    }
    return result;
  };
  // Package folders of the loaded project that the opened one no longer uses (the notes library
  // moved from `specs/notas/` to `specs/notes/`): tracked as written, with nothing to snapshot, so the
  // first save removes them through the same path as a removed specialization.
  for (const dir of options.supersededPackageDirs ?? []) {
    const key = `superseded:${dir}`;
    packageCache.set(key, new Map());
    writtenPackages.set(dir, { key, specRel: '' });
  }
  // Packages that only exist in memory: in the cache and outside `writtenPackages`, so the first
  // save writes them (the `trackPackages` above would take them as written).
  for (const staged of options.stagedPackages ?? []) {
    cachePackage(staged.spec, staged.files);
    for (const s of options.project.specializations) {
      const dir = packageDirOf(s.file);
      if (s.id !== staged.spec.id) continue;
      writtenSpecs.delete(s.file);
      if (dir !== null) writtenPackages.delete(dir);
    }
  }
  /** Reads the folder from disk into the cache (once per `id@version`), before it is rewritten or deleted. */
  const snapshotPackage = async (dir: string, written: WrittenPackage) => {
    if (packageCache.has(written.key)) return;
    const files = new Map<string, string | Blob>();
    const paths = (await storage.listSpecDir(dir)).filter(
      (path) => path.slice(dir.length + 1) !== written.specRel,
    );
    // Reads in parallel with a limit; the map follows the order of the listing.
    const read = await mapLimit(paths, FOLDER_CONCURRENCY, async (path) => {
      const blob = await storage.readSpecFile(path);
      if (!blob) return null;
      const rel = path.slice(dir.length + 1);
      // In-memory copy: in a folder, the `File` read stops being readable when it is removed.
      const data = isTextPackageFile(rel)
        ? await blob.text()
        : new Blob([await blob.arrayBuffer()], { type: blob.type });
      return [rel, data] as const;
    });
    for (const item of read) if (item) files.set(item[0], item[1]);
    packageCache.set(written.key, files);
  };
  const forgetSpecsUnder = (dir: string) => {
    for (const file of [...writtenSpecs.keys()]) {
      if (file.startsWith(`${dir}/`)) writtenSpecs.delete(file);
    }
  };
  // Pre-migration original not yet kept: the first save writes it first.
  let pendingBackup = options.migratedFrom ?? null;
  const backupSaved = signal<number | null>(null);

  // What the session knows about the `mapping.json` on disk: the revision and the text it read (or wrote
  // last) and the `lastModified` seen. The revision lives here, not in the store's project: each save
  // increments it without creating an undo entry or rendering the interface.
  let disk: DiskState = {
    revision: options.project.revision,
    text: options.loadedText ?? null,
    lastModified: null,
  };
  // The committed snapshot that the disk has (by identity): decides whether there is anything to save. It starts out
  // equal to the open project only when the file is exactly its serialization.
  let written: Project | null = sameAsDisk(options.project, options.loadedText)
    ? store.committed.peek()
    : null;
  // The committed snapshot of the last zip that went out (`noteExported`, at the download point):
  // writing it later is not a "change". Generating the zip without downloading does not count (8.7).
  let exported: Project | null = null;
  const conflict = signal<ExternalConflict | null>(null);
  const reloads = signal(0);
  const watchable = typeof storage.statMapping === 'function';
  // Stamp (size + date) of each image file as the session knows it.
  const imageStamps = new Map<string, string | null>();
  const stampOf = (path: string): Promise<string | null> =>
    storage.statImage ? storage.statImage(path).catch(() => null) : Promise.resolve(null);
  const stampImages = async (paths: readonly string[]) => {
    // In parallel (one `stat` per image, no dependency among them); writes in order.
    const stamps = await Promise.all(paths.map(stampOf));
    paths.forEach((path, i) => imageStamps.set(path, stamps[i] ?? null));
  };
  const initialStamps = watchable
    ? stampImages(imageFileNames(options.project.containers)).catch(reportCleanupFailure)
    : Promise.resolve();
  const putImage = async (path: string, data: Blob) => {
    await storage.writeImage(path, data);
    pendingFiles.add(path);
    if (watchable) imageStamps.set(path, await stampOf(path));
  };
  /** Files in `images/` in storage; unreadable = empty list (the choice goes on with what the session knows). */
  const listStoredImages = async (): Promise<string[]> => {
    try {
      return await storage.listImages();
    } catch (e) {
      reportError('session.listImages', e);
      return [];
    }
  };
  /** Everything that occupies a name in `images/` and the session knows without reading the folder. */
  const sessionImageFiles = (): string[] => [
    ...store.referencedImageFiles(),
    ...stored,
    ...pendingFiles,
    ...trash.keys(),
    ...reservedFiles,
  ];
  /**
   * Chooses and reserves the path of a new image: free among the containers, the undo
   * history, the trash, the saves in progress and the files already in the folder (cited or
   * not), case-insensitively. The reservation happens before any other
   * `await`; the caller releases it (`reservedFiles.delete`) when done.
   */
  const reserveImageFile = async (name: string): Promise<string> => {
    const listed = await listStoredImages();
    const path = uniqueImageFile(
      currentProject(store),
      safeFileName(name),
      new Set([...listed, ...sessionImageFiles()]),
    );
    reservedFiles.add(path);
    return path;
  };
  /** An image file's bytes: a deleted container's file is still in the trash while undo can bring it back. */
  const readStoredImage = async (path: string): Promise<Blob | null> =>
    trash.get(path) ?? storage.readImage(path);
  /** Removes the files a failed paste wrote (or started to write), as `addImages` does. */
  const removeWritten = async (paths: readonly string[]): Promise<void> => {
    for (const path of paths) {
      stored.delete(path);
      pendingFiles.delete(path);
      await storage.removeImage(path).catch(reportCleanupFailure);
    }
  };
  /**
   * Copies one original file under a new reserved name: `null` when it cannot be read. The path goes into `written`
   * before the write, so a write that fails half way is removed too. The copy is not in `stored` yet: a save that
   * finishes while the paste goes on would delete it, as nothing cites it until the single store action.
   */
  const copyImageFile = async (
    original: string,
    written: string[],
    read: (path: string) => Promise<Blob | null>,
  ): Promise<string | null> => {
    // `async`: a source that throws before it returns a promise is an unreadable file, not a failed paste.
    const blob = await (async () => read(original))().catch((e: unknown) => {
      reportError('session.pasteItems', e);
      return null;
    });
    if (blob === null) return null;
    const path = await reserveImageFile(original.slice(original.lastIndexOf('/') + 1));
    try {
      written.push(path);
      await putImage(path, blob);
      return path;
    } finally {
      reservedFiles.delete(path);
    }
  };
  /** Why the project cannot be edited now, as the store would say it (`null`: it can). */
  const editBlock = (): PasteOutcome | null => {
    if (!store.project.value) return { ok: false, error: 'no-project' };
    if (store.readOnly.value) return { ok: false, error: 'read-only' };
    if (store.reviewing.value) return { ok: false, error: 'reviewing' };
    return null;
  };
  /** Copies every original under a new name, reporting the progress; `null` when one cannot be read (`written` has the rest). */
  const copyOriginals = async (
    originals: readonly string[],
    written: string[],
    read: (path: string) => Promise<Blob | null>,
    onProgress: ((progress: PasteProgress) => void) | undefined,
  ): Promise<ReadonlyMap<string, string> | null> => {
    const files = new Map<string, string>();
    for (const [i, original] of originals.entries()) {
      onProgress?.({ current: i + 1, total: originals.length });
      const copy = await copyImageFile(original, written, read);
      if (copy === null) return null;
      files.set(original, copy);
    }
    return files;
  };
  /** The store action after the files are written: the copies join `stored` first, and a refusal removes them. */
  const applyPaste = async (
    written: readonly string[],
    apply: () => PasteOutcome,
  ): Promise<PasteOutcome> => {
    if (written.some((path) => !pendingFiles.has(path))) throw new Error('copy lost');
    for (const path of written) stored.add(path);
    const result = apply();
    if (!result.ok) await removeWritten(written);
    else if (written.length > 0) await saver.flush();
    return result;
  };
  /**
   * The paste's files and then its single store action (`apply`, given the map from each original file to its copy).
   * One at a time, like an import. Nothing is left on a failure: the copies written so far are removed. A copy joins
   * `stored` only right before `apply` (nothing awaits in between); one that a reload of the project removed while the
   * paste went on (`adopt` clears `pendingFiles`) fails the paste. `foreign` (a paste from another project, decision
   * 11): its `refusal` runs before any file is read or written, and the originals come from its `read`.
   */
  const pasteWithFiles = async (
    originalsOf: () => readonly string[],
    apply: (files: ReadonlyMap<string, string>) => PasteOutcome,
    onProgress: ((progress: PasteProgress) => void) | undefined,
    foreign?: {
      readonly read: (path: string) => Promise<Blob | null>;
      readonly refusal: () => PasteOutcome | null;
    },
  ): Promise<PasteOutcome> => {
    const blocked = editBlock() ?? foreign?.refusal() ?? null;
    if (blocked) return blocked;
    const written: string[] = [];
    try {
      const files = await copyOriginals(
        originalsOf(),
        written,
        foreign?.read ?? readStoredImage,
        onProgress,
      );
      if (files === null) {
        await removeWritten(written);
        return { ok: false, error: 'image-missing' };
      }
      return await applyPaste(written, () => apply(files));
    } catch (e) {
      reportError('session.pasteItems', e);
      await removeWritten(written);
      return { ok: false, error: 'failed' };
    }
  };
  const statMapping = (): Promise<number | null> =>
    storage.statMapping ? storage.statMapping().catch(() => null) : Promise.resolve(null);
  /**
   * The only point where the session reads the `mapping.json` after it is open (ESLint rule). In a folder,
   * a single read (`getFile`) brings the text and the date; without `loadMappingStamped`, the date is `null`.
   */
  const readMapping = async (): Promise<{
    readonly text: string;
    readonly lastModified: number | null;
  } | null> => {
    if (!storage.loadMappingStamped) {
      const text = await storage.loadMapping();
      return text === null ? null : { text, lastModified: null };
    }
    return storage.loadMappingStamped();
  };
  const readMappingText = async () => (await readMapping())?.text ?? null;

  /**
   * Does the disk differ from what the session read or wrote? With the text known, any difference
   * counts (the `revision` is part of it, so a hand edit, which does not change it, is also
   * noticed); without the text, only the `revision` can tell.
   */
  const changedExternally = (text: string): boolean =>
    disk.text !== null ? text !== disk.text : readRevision(text) !== disk.revision;

  // The file's date as it was on open, so the first check does not need to read it.
  // The `stat` comes after the read that opened the project, so it only holds if the file is still the
  // known one (read here once); if it already changed, the first check treats it as usual.
  const initialStat = watchable
    ? (async () => {
        if (disk.lastModified !== null) return;
        // A single read: the text and the date come together (without the date, it falls back to the earlier `stat`).
        const read = await readMapping().catch(() => null);
        if (read === null || changedExternally(read.text) || disk.lastModified !== null)
          return;
        const modified = read.lastModified ?? (await statMapping());
        if (modified !== null) disk = { ...disk, lastModified: modified };
      })()
    : Promise.resolve();

  /**
   * Can it write? With no file (deleted from outside) or with the file equal to the known one, yes. Empty
   * and different means someone is writing: wait and reread, up to `EMPTY_RETRY_ATTEMPTS` times, and then
   * give up (`EmptyMappingError`). Truly different: open the conflict and refuse
   * (`ExternalChangeError`). Without the known text (`loadedText` absent; the app always passes it)
   * the session only compares revisions, and an empty file has no revision: there is no way to tell whether it is
   * someone's, so it writes, as before.
   */
  const assertWritable = async () => {
    for (let attempt = 1; ; attempt++) {
      const text = await readMappingText();
      if (text === null || !changedExternally(text)) return;
      if (text.trim() === '' && disk.text === null) return;
      if (text.trim() !== '') {
        conflict.value = { reloadFailed: false };
        throw new ExternalChangeError();
      }
      if (attempt >= EMPTY_RETRY_ATTEMPTS) throw new EmptyMappingError();
      await sleep(EMPTY_RETRY_DELAY_MS);
    }
  };

  /**
   * Updates the library issues after a save: only the specializations whose package
   * was written (`libraryDirty`) are validated again, from the in-memory files (one without an in-memory
   * copy, or without a previous result, is read from disk, just that one); the others stay as
   * they were and those the project no longer has go away. The result is that of `loadLibraryIssues`.
   */
  const refreshLibraryIssues = async (p: Project) => {
    const previous = libraryIssues.value;
    // Snapshot: whatever becomes dirty during the `await` below is left for the next refresh.
    const pending = [...libraryDirty];
    const dirty = new Set(pending);
    const specs = specFiles(p);
    const known = new Map<string, readonly AppLibraryIssue[]>();
    const unknown: Project['specializations'][number][] = [];
    for (const s of p.specializations) {
      if (packageDirOf(s.file) === null) continue;
      const issues = dirty.has(s.id)
        ? memoryLibraryIssues(s, specs.get(s.file))
        : previous.get(s.id);
      if (issues) known.set(s.id, issues);
      else unknown.push(s);
    }
    const fromDisk = await loadLibraryIssues(storage, { specializations: unknown });
    const next = new Map<string, readonly AppLibraryIssue[]>();
    for (const s of p.specializations) {
      const issues = known.get(s.id) ?? fromDisk.get(s.id);
      if (issues) next.set(s.id, issues);
    }
    for (const id of pending) libraryDirty.delete(id);
    libraryIssues.value = next;
  };

  /** Validates the specialization from the in-memory package (plus its text); `undefined` without the copy. */
  const memoryLibraryIssues = (
    s: { readonly id: string; readonly version: number; readonly file: string },
    specText: string | undefined,
  ): readonly AppLibraryIssue[] | undefined => {
    const dir = packageDirOf(s.file);
    const cached = packageCache.get(packageKey(s));
    if (dir === null || !cached || specText === undefined) return undefined;
    const files = new Map(cached).set(s.file.slice(dir.length + 1), specText);
    return libraryIssuesOf(s, dir, packageEntriesOf(dir, files));
  };

  /**
   * The library packages that the project carries and the folder does not have yet (the new version, or the one that
   * came back through undo): keeps the old version in memory (in parallel with a limit) and returns
   * one write per file. Each package only enters `writtenPackages` when its last file
   * was written; the old version is only kept, nothing is deleted now.
   */
  const planPackageWrites = async (p: Project): Promise<Job[]> => {
    const planned: PlannedPackage[] = [];
    for (const s of p.specializations) {
      const dir = packageDirOf(s.file);
      if (dir === null || !s.spec) continue;
      const key = packageKey(s);
      const have = writtenPackages.get(dir);
      if (have?.key === key) continue;
      const files = packageCache.get(key);
      if (!files) {
        reportError(
          'session.package',
          `package ${quotedName(key)} missing from memory: ${dir}`,
        );
        continue;
      }
      planned.push({ spec: s, dir, key, have, files });
    }
    await mapLimit(
      planned.filter((pkg) => pkg.have),
      FOLDER_CONCURRENCY,
      (pkg) => snapshotPackage(pkg.dir, pkg.have as WrittenPackage),
    );
    const jobs: Job[] = [];
    for (const pkg of planned) {
      // The specialization file needs to be rewritten with the new version.
      forgetSpecsUnder(pkg.dir);
      staleDirs.add(pkg.dir);
      let remaining = pkg.files.size;
      const done = () => {
        writtenPackages.set(pkg.dir, {
          key: pkg.key,
          specRel: pkg.spec.file.slice(pkg.dir.length + 1),
        });
        libraryDirty.add(pkg.spec.id);
        packagesTouched = true;
        wrotePackage = true;
      };
      if (remaining === 0) done();
      for (const [rel, data] of pkg.files) {
        jobs.push(async () => {
          await storage.writeSpecFile(`${pkg.dir}/${rel}`, data);
          if (--remaining === 0) done();
        });
      }
    }
    return jobs;
  };

  /** One write per new or changed `specs/` copy; records the text after it is written. */
  const planSpecWrites = (specs: ReadonlyMap<string, string>): Job[] =>
    [...specs]
      .filter(([file, text]) => writtenSpecs.get(file) !== text)
      .map(([file, text]) => async () => {
        await storage.writeSpec(file, text);
        writtenSpecs.set(file, text);
      });

  /** One write per new or changed icon pack file; records the text after it is written. */
  const planPackWrites = (packs: ReadonlyMap<string, string>): Job[] =>
    [...packs]
      .filter(([file, text]) => writtenPacks.get(file) !== text)
      .map(([file, text]) => async () => {
        await storage.writeIconPack(file, text);
        writtenPacks.set(file, text);
      });

  /**
   * Writes the project: restores images that came back (undo) and writes the new or changed
   * `specs/` copies, writes the `mapping.json` and only then removes the
   * images, copies and package files that are no longer used. This way the `mapping.json`
   * on disk never points to an already deleted file: nothing is deleted before the new
   * `mapping.json` (the folder of a package whose version changes is rewritten over, not deleted). It writes the
   * committed project: a gesture in progress only reaches the disk once committed
   * (`commitGesture` bumps the revision and schedules).
   * Once the `mapping.json` is written, the save counts as done: a cleanup failure goes to
   * Diagnostics (`session.cleanup`) and the next save tries again.
   */
  const writeProject = async (p: Project, minRevision = 0) => {
    wrotePackage = false;
    await assertWritable();
    let wrote = false;
    if (pendingBackup) {
      // If the backup fails, the save fails with it: the original is not overwritten.
      const date = options.now ? new Date(options.now()) : new Date();
      await storage.writeBackup(
        backupFileName(pendingBackup.version, date),
        pendingBackup.text,
      );
      backupSaved.value = pendingBackup.version;
      pendingBackup = null;
    }
    const referenced = new Set(imageFileNames(p.containers));
    for (const file of referenced) {
      const blob = trash.get(file);
      if (stored.has(file) || !blob) continue;
      await putImage(file, blob);
      stored.add(file);
      trash.delete(file);
      wrote = true;
    }
    // Library packages: the new version (or the one that came back through undo) goes in before the
    // `mapping.json`, rewritten OVER the folder: the old version is only kept in memory
    // (for undo) and nothing is deleted now, not even the specialization file, which the
    // `specFiles` loop below rewrites. The files that only the old version had stay until the
    // `mapping.json` is written (`sweepPackages`). Remaining window: during the rewrite the folder
    // may have files of the new version while the `mapping.json` still cites the old one; nothing disappears.
    const specs = specFiles(p);
    // All the files (the package's and the `specs/` copies) are written before the `mapping.json`, in
    // parallel with a limit; each one only records what it wrote after it is written, and the failure of
    // any one aborts the save here.
    const packs = iconPackFiles(p);
    const jobs = [
      ...(await planPackageWrites(p)),
      ...planSpecWrites(specs),
      ...planPackWrites(packs),
    ];
    await mapLimit(jobs, FOLDER_CONCURRENCY, (job) => job());
    if (jobs.length > 0 || wrotePackage) wrote = true;
    // The writes above take time: checks again before overwriting the file.
    if (wrote) await assertWritable();
    const revision = Math.max(disk.revision + 1, minRevision);
    const text = serialize({ ...fileOf(p), revision });
    await storage.saveMapping(text);
    disk = { revision, text, lastModified: await statMapping() };
    written = p;
    // Only what this `mapping.json` cites stops being pending: an image added during this
    // save (not cited by `p`) stays pending until the save that cites it.
    for (const file of referenced) pendingFiles.delete(file);
    if (p !== exported) options.onChanged?.();
    await cleanUp(referenced, specs, citedPackFiles(p)).catch(reportCleanupFailure);
    if (packagesTouched) {
      packagesTouched = false;
      await refreshLibraryIssues(p);
    }
  };

  /**
   * Does the disk already have `p`? By identity (the shortcut) or by content except for the project's `updatedAt`
   * : undo stamps a new `updatedAt` on the restored snapshot, and going back to what
   * the disk has is not a change to write (S5). Only valid with `written` known (see `sameAsDisk`).
   */
  const onDisk = (p: Project): boolean => {
    if (p === written) return true;
    if (written === null || disk.text === null || !packsWritten(p)) return false;
    return (
      serialize({
        ...fileOf(p),
        revision: disk.revision,
        project: { ...p.project, updatedAt: written.project.updatedAt },
      }) === disk.text
    );
  };

  /** Does the disk have the text of every icon pack of `p`? (`mapping.json` does not carry their icons.) */
  const packsWritten = (p: Project): boolean =>
    [...iconPackFiles(p)].every(([file, text]) => writtenPacks.get(file) === text);

  /** The autosave's write (the queue's `save()`): nothing to do if the disk already has the committed one. */
  const persist = async () => {
    const p = store.committed.peek();
    if (!p || onDisk(p) || suspended.peek()) return;
    try {
      await measure(
        () => (wrotePackage ? 'library' : 'save'),
        () => writeProject(p),
      );
    } catch (e) {
      if (e instanceof EmptyMappingError) reportError('session.emptyMapping', e);
      throw e;
    }
  };

  /** Removes the images and `specs/` copies that the written `mapping.json` no longer uses. */
  const cleanUp = async (
    referenced: ReadonlySet<string>,
    specs: ReadonlyMap<string, string>,
    packFiles: ReadonlySet<string>,
  ) => {
    const inHistory = store.referencedImageFiles();
    for (const file of [...stored]) {
      if (referenced.has(file)) continue;
      if (inHistory.has(file)) {
        const blob = await storage.readImage(file);
        // In-memory copy: in a folder, the `File` read stops being readable when the file
        // is removed right below, and "redo" needs to rewrite the image.
        if (blob)
          trash.set(
            file,
            new Blob([await blob.arrayBuffer()], {
              type: blob.type || imageMimeType(file),
            }),
          );
      }
      await storage.removeImage(file);
      imageStamps.delete(file);
      stored.delete(file);
    }
    // The history shrinks (limit of 100, a new gesture discards "redo"): releases
    // the content of the files that no snapshot would restore anymore.
    const stillInHistory = store.referencedImageFiles();
    for (const file of [...trash.keys()]) {
      if (!stillInHistory.has(file)) trash.delete(file);
    }
    // Package folders that the written `mapping.json` no longer uses: keeps the content in memory
    // (undo may bring it back) and removes the whole folder.
    const usedDirs = new Set([...specs.keys()].map((file) => packageDirOf(file)));
    for (const [dir, written] of [...writtenPackages]) {
      if (usedDirs.has(dir)) continue;
      await snapshotPackage(dir, written);
      await storage.removeSpecDir(dir);
      forgetSpecsUnder(dir);
      writtenPackages.delete(dir);
      staleDirs.delete(dir);
      packagesTouched = true;
    }
    for (const file of [...writtenSpecs.keys()]) {
      if (specs.has(file)) continue;
      await storage.removeSpec(file);
      writtenSpecs.delete(file);
    }
    await removeOrphanPacks(packFiles);
    await sweepPackages();
  };

  /** Removes the icon pack files that the written `mapping.json` no longer cites (after it was written). */
  const removeOrphanPacks = async (cited: ReadonlySet<string>) => {
    for (const file of [...writtenPacks.keys()]) {
      if (cited.has(file)) continue;
      await storage.removeIconPack(file);
      writtenPacks.delete(file);
    }
  };

  /**
   * Removes from the rewritten package folders the files that the written version does not have (those of the
   * old version) and that are not the specialization file. Recomputes from the folder listing, so a
   * failure midway (or in the listing) loses nothing: the folder stays in `staleDirs` and the next
   * save tries again.
   */
  const sweepPackages = async () => {
    for (const dir of [...staleDirs]) {
      const have = writtenPackages.get(dir);
      const files = have ? packageCache.get(have.key) : undefined;
      if (!have || !files) {
        // A folder that left the project (`cleanUp` already removed it) or a version without known content.
        staleDirs.delete(dir);
        continue;
      }
      for (const path of await storage.listSpecDir(dir)) {
        const rel = path.slice(dir.length + 1);
        if (rel === have.specRel || files.has(rel)) continue;
        await storage.removeSpecFile(path);
      }
      staleDirs.delete(dir);
    }
  };

  /**
   * The pack files for the zip: the project's content; a cited pack the app does not read (`icons: null`) goes as it
   * is in storage (raw text, unchanged) and one that does not exist there stays out.
   */
  const collectIconPacks = async (p: Project): Promise<Map<string, string>> => {
    const files = iconPackFiles(p);
    for (const pack of p.iconPacks ?? []) {
      if (pack.icons !== null || files.has(pack.file)) continue;
      const raw = await storage.readIconPack(pack.file).catch((e: unknown) => {
        reportError('session.readIconPack', e);
        return null;
      });
      if (raw !== null) files.set(pack.file, raw);
    }
    return files;
  };

  const saver = createAutoSaver(persist, options.autosaveDelay);
  /**
   * Expensive operations (images and specializations) save without waiting for the debounce: the work
   * of redoing them is too big to stay only in memory until the debounce ends. The save joins the
   * same queue as the autosave, so two in a row do not run in parallel.
   */
  const saveNow = <R extends { readonly ok: boolean }>(result: R): R => {
    if (result.ok) void saver.flush();
    return result;
  };
  const actions: ProjectActions = {
    ...baseActions,
    removeContainer: (containerId) => saveNow(baseActions.removeContainer(containerId)),
    // The package goes into the in-memory cache before the operation, so the save (which starts in `saveNow`)
    // writes it and the layout of the operation reads the new version's components from it (`withCachedPackages`).
    applySpecialization: (spec, packageFiles) =>
      saveNow(
        withStagedPackage(spec, packageFiles, () =>
          baseActions.applySpecialization(spec, packageFiles),
        ),
      ),
    updateSpecialization: (spec, texts, packageFiles, renameFrom) =>
      saveNow(
        withStagedPackage(spec, packageFiles, () =>
          baseActions.updateSpecialization(spec, texts, packageFiles, renameFrom),
        ),
      ),
    removeSpecialization: (specId, mode, texts) =>
      saveNow(baseActions.removeSpecialization(specId, mode, texts)),
  };
  const threadActions = createThreadActions({
    store,
    threads,
    identity: who.effective,
    now,
    newId: options.newId ?? (() => crypto.randomUUID()),
    ...(storage.copyId === undefined ? {} : { copyId: storage.copyId }),
  });
  const proposalActions = createProposalActions({
    store,
    proposals,
    storage,
    now,
    newId: options.newId ?? (() => crypto.randomUUID()),
    identity: who.effective,
    catalog: () => components.catalog.peek(),
    people: () => peopleNames.peek(),
    // The accepted image enters the project like the import ones: the session takes over managing it
    // (and undo removes and restores it through the same path as the other images).
    takenImageFiles: async () =>
      new Set([...(await listStoredImages()), ...sessionImageFiles()]),
    putProjectImage: async (path, data) => {
      await putImage(path, data);
      stored.add(path);
    },
    dropProjectImage: async (path) => {
      if (stored.delete(path)) await storage.removeImage(path);
      pendingFiles.delete(path);
      imageStamps.delete(path);
    },
    stagePackage: cachePackage,
    flush: () => saver.flush(),
    ...(folderCalls ? { measure } : {}),
  });

  /** Who sees does not change with the project locked, in review or with a gesture in progress. */
  const localChangeBlocked = (): ActionResult | null => {
    if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
    if (store.reviewing.peek()) return { ok: false, error: 'reviewing' };
    if (store.gestureActive.peek()) return { ok: false, error: 'gesture-active' };
    return null;
  };
  /** The file changes without the project changing (the perspective moved place): forces the rewrite. */
  const rewriteFile = () => {
    written = null;
    saver.schedule();
  };
  /** Only me: writes to the browser first; the file is rewritten afterwards, without it. */
  const makeLocal = async (id: string): Promise<ActionResult> => {
    if (!perspective.localAvailable) return { ok: false, error: 'local-unavailable' };
    if (!(await localSync.persistIncluding(id))) {
      return { ok: false, error: 'local-unavailable' };
    }
    perspective.setLocal(id, true);
    rewriteFile();
    return { ok: true, value: undefined };
  };
  /** For everyone: the file writes with it and only then does the browser forget it. */
  const makeShared = async (id: string): Promise<ActionResult> => {
    localSync.hold(id);
    perspective.setLocal(id, false);
    rewriteFile();
    const saved = await saver.flush();
    if (!saved.ok) perspective.setLocal(id, true);
    localSync.release(id);
    return saved.ok
      ? { ok: true, value: undefined }
      : { ok: false, error: 'save-failed' };
  };
  const setPerspectiveLocal = async (
    id: string,
    local: boolean,
  ): Promise<ActionResult> => {
    const blocked = localChangeBlocked();
    if (blocked) return blocked;
    const current = store.committed.peek();
    if (!current) return { ok: false, error: 'no-project' };
    if (!current.perspectives.some((x) => x.id === id)) {
      return { ok: false, error: 'not-found' };
    }
    if (perspective.localIds.peek().has(id) === local)
      return { ok: true, value: undefined };
    return local ? makeLocal(id) : makeShared(id);
  };
  const perspectiveActions = createPerspectiveActions({
    store,
    state: perspective,
    newId: options.newId ?? (() => crypto.randomUUID()),
    setPerspectiveLocal,
  });

  let lastRevision = store.revision.peek();
  const stopWatching = effect(() => {
    const revision = store.revision.value;
    if (revision === lastRevision) return;
    lastRevision = revision;
    // By identity (cheap, on every edit); the save checks the content (`onDisk`) and,
    // if undo went back to what the disk has, it only fixes the status, without reading or writing.
    if (store.committed.peek() !== written) {
      saver.schedule();
    } else if (saver.status.peek() !== 'saved') {
      void saver.flush();
    }
  });

  /**
   * Swaps the in-memory project for the one that came from disk, discarding history and pending changes. Only
   * from inside a queue job, right after the guard (`idle()`), with no `await` before
   * swapping the project. Deletes the image files that the session wrote and that no written `mapping.json`
   * cites (`pendingFiles`): without this they would be orphaned in the folder forever.
   */
  const adopt = async (
    loaded: Extract<LoadProjectResult, { ok: true }>,
    modified: number | null,
  ) => {
    const { project } = loaded;
    // The in-memory "Only me" ones carry over to the project from disk, reconciled with the change.
    const carried = carryLocalPerspectives(
      store.committed.peek(),
      project,
      perspective.localIds.peek(),
    );
    batch(() => {
      perspective.setLocalIds(carried.ids);
      perspective.arrivals.value = [];
      store.load(carried.project, { readOnly: loaded.readOnly });
    });
    // `load` resets the store's revision counter, which would schedule a save: discards it.
    lastRevision = store.revision.peek();
    saver.reset();
    const referenced = new Set(imageFileNames(project.containers));
    const orphans = [...pendingFiles].filter((file) => !referenced.has(file));
    pendingFiles.clear();
    stored.clear();
    for (const file of referenced) stored.add(file);
    trash.clear();
    writtenSpecs.clear();
    for (const [file, text] of specFiles(project)) writtenSpecs.set(file, text);
    // The packs the loaded project no longer cites stay tracked (as not ours to rewrite): the next save removes them.
    const reloadedPacks = trackedPacks(project, writtenPacks.keys());
    writtenPacks.clear();
    for (const [file, text] of reloadedPacks) writtenPacks.set(file, text);
    packageCache.clear();
    libraryDirty.clear();
    staleDirs.clear();
    trackPackages(project);
    // The package files may have changed from outside without changing the version: reads again.
    components.invalidate();
    catalogs.invalidate();
    libraryIssues.value = loaded.libraryIssues;
    // A file that is already in the current schema needs no backup: clears what was left over from opening.
    pendingBackup =
      loaded.migratedFrom === null
        ? null
        : { version: loaded.migratedFrom, text: loaded.text };
    disk = {
      revision: readRevision(loaded.text) ?? 0,
      text: loaded.text,
      lastModified: modified,
    };
    written = sameAsDisk(project, loaded.text) ? store.committed.peek() : null;
    reloads.value++;
    for (const file of orphans) {
      await storage.removeImage(file).catch(reportCleanupFailure);
      imageStamps.delete(file);
    }
  };

  /**
   * Compares the image files with what the session knows and reports the replaced or
   * new ones (`all`: after reloading the project, where new images also count).
   */
  const checkImages = async (all: boolean) => {
    const project = store.project.peek();
    if (!project || !storage.statImage) return;
    await initialStamps;
    const changed: string[] = [];
    const current = new Set<string>();
    // The stamps are independent: read together, compared in the order of the containers.
    const stamped = await Promise.all(
      imageFileNames(project.containers).map(
        async (file) => [file, await stampOf(file)] as const,
      ),
    );
    for (const [file, stamp] of stamped) {
      current.add(file);
      const known = imageStamps.has(file);
      if (known ? imageStamps.get(file) !== stamp : all) changed.push(file);
      imageStamps.set(file, stamp);
    }
    for (const path of [...imageStamps.keys()]) {
      if (!current.has(path)) imageStamps.delete(path);
    }
    if (changed.length > 0) options.onImagesChanged?.(changed);
  };

  let closed = false;
  /** Nothing local to lose: no pending save and no gesture in progress. */
  const idle = () => saver.status.peek() === 'saved' && !store.gestureActive.peek();

  /**
   * The check job (in the queue: no save runs alongside). User edits
   * keep happening between the `await`s (they are synchronous), so the `idle()` guard is reread
   * right before swapping the project.
   */
  const syncProject = async (images: boolean): Promise<SyncResult> => {
    if (closed || suspended.peek() || !store.project.peek() || conflict.peek())
      return 'unchanged';
    if (store.gestureActive.peek()) return 'busy';
    // A scheduled or queued save: it checks the file itself before saving.
    if (saver.status.peek() === 'saving') return 'busy';
    await initialStat;
    const modified = await statMapping();
    let result: SyncResult = 'unchanged';
    if (modified !== null && modified !== disk.lastModified) {
      const text = await readMappingText();
      if (text !== null && changedExternally(text)) {
        const erroring = saver.status.peek() === 'error';
        if (text.trim() === '' && !erroring) {
          // An editor still writing; with no pending change, nothing to protect: tries again in the next cycle.
        } else if (erroring) {
          // The pending change does not reach the disk on its own: the person decides (a file that stayed empty
          // for good also lands here, and "Keep mine" is the way out).
          conflict.value = { reloadFailed: false };
          result = 'conflict';
        } else {
          const loaded = await loadProject(storage);
          // Unreadable (an editor still writing): tries again in the next cycle.
          if (loaded.ok) {
            if (closed) return 'unchanged';
            // An edit came in during the reads: its save decides.
            if (!idle()) return 'busy';
            await adopt(loaded, modified);
            result = 'reloaded';
          }
        }
      } else if (text !== null) {
        // Only the date changed (a `touch`, a cloud sync): the content is the same.
        disk = { ...disk, lastModified: modified };
      }
    }
    if (result === 'reloaded' || images) await checkImages(result === 'reloaded');
    return result;
  };

  // The check that is queued and not yet started: concurrent calls accumulate `images`
  // in it and get the same promise (one in progress and at most one waiting).
  let pendingSync: { promise: Promise<SyncResult>; images: boolean } | null = null;
  const sync = (syncOptions: { readonly images?: boolean } = {}): Promise<SyncResult> => {
    if (!watchable || closed || suspended.peek() || !store.project.peek())
      return Promise.resolve('unchanged');
    if (pendingSync) {
      pendingSync.images ||= syncOptions.images === true;
      return pendingSync.promise;
    }
    const entry = {
      images: syncOptions.images === true,
      promise: Promise.resolve<SyncResult>('unchanged'),
    };
    // The whole cycle (the project file and the proposal and conversation scans) is a
    // single measurement.
    entry.promise = measure('sync', async () => {
      const result = await saver.enqueue(() => {
        pendingSync = null;
        return syncProject(entry.images);
      });
      // Proposals do not wait for the project: decisions and notes are written right away and
      // redone on top of the disk version, so there is no "pending local change" to protect.
      // Outside the session queue: the proposals queue may wait for it (`flush`), never the
      // other way around.
      // The conversations too: only `comments/`, by stamp, reading only the file that changed.
      // The two scans share no file, queue or state (`proposals/` and
      // `comments/`, each with its own queue): they run together.
      // The full check (focus, return to the page: `images`) also looks at the final proposals;
      // the cycle one skips them, already read (stage #1777, decision 8).
      // The full check also rereads `shared.json` (it may re-resolve the people's source).
      if (!closed && entry.images) {
        await shared.refresh().catch((e: unknown) => reportError('shared.refresh', e));
      }
      await Promise.all([
        !closed && storage.statProposal
          ? proposals
              .scan({ full: entry.images })
              .catch((e: unknown) => reportError('proposals.scan', e))
          : undefined,
        !closed && storage.statThread
          ? threads.scan().catch((e: unknown) => reportError('threads.scan', e))
          : undefined,
        // The people too, by stamp, only in a folder (the other storages change only through
        // the session itself).
        !closed && people.canScan()
          ? people.scan().catch((e: unknown) => reportError('people.scan', e))
          : undefined,
      ]);
      return result;
    });
    pendingSync = entry;
    return entry.promise;
  };

  /**
   * The people the zip carries (decision 30): the project's own `people/` exactly as on disk. While
   * the shared folder is in use `session.people` shows the team's, so the own ones are read again
   * through a store of their own; the team profiles and `shared.json` never go in the zip.
   */
  const collectOwnPeople = async (): Promise<Map<string, string | Blob>> => {
    if (!shared.using()) return people.collect();
    const own = createPeopleStore({
      storage,
      initial: await loadPeople(storage, '', false),
    });
    try {
      await own.settled();
      return await own.collect();
    } finally {
      own.dispose();
    }
  };

  /** The `adoptProject` job: check, write `mapping.json`, then swap the project as a reload does. */
  const adoptProjectJob = async (project: Project): Promise<AdoptProjectResult> => {
    if (store.readOnly.peek() || !store.project.peek())
      return { ok: false, error: 'read-only' };
    const busy = () => closed || store.gestureActive.peek();
    if (busy()) return { ok: false, error: 'busy' };
    try {
      await writeProject(project, project.revision);
    } catch (e) {
      if (e instanceof ExternalChangeError) return { ok: false, error: 'conflict' };
      reportError('session.adoptProject', e);
      return { ok: false, error: 'write-failed' };
    }
    // The write is awaited: the session may have closed or a gesture started meanwhile.
    if (busy()) return { ok: false, error: 'busy' };
    const revision = disk.revision;
    const adopted = { ...project, revision };
    const text = disk.text ?? serialize(adopted);
    const modified = disk.lastModified;
    await adopt(
      {
        ok: true,
        project: adopted,
        readOnly: false,
        migratedFrom: null,
        discardedUrlTemplates: [],
        discardedInherit: [],
        text,
        libraryIssues: libraryIssues.peek(),
      },
      modified,
    );
    await checkImages(true);
    return { ok: true, revision };
  };

  const adoptProject = (project: Project): Promise<AdoptProjectResult> =>
    saver.enqueue(() => adoptProjectJob(project));

  const suspendable = (): boolean =>
    !closed &&
    !!store.project.peek() &&
    !store.gestureActive.peek() &&
    !conflict.peek() &&
    saver.status.peek() !== 'error';

  const suspend = async (): Promise<SuspendResult> => {
    // One switch at a time: a second `suspend` must not be able to `resume` the first one's session.
    if (suspended.peek() || !suspendable()) return { ok: false, error: 'busy' };
    if (!(await saver.flush()).ok) return { ok: false, error: 'busy' };
    // A proposal, conversation or profile write already queued ends before the files are handed over.
    await Promise.all([proposals.settled(), threads.settled(), people.settled()]);
    // Edits come in between the awaits: whatever is not on disk by now is not handed over.
    if (suspended.peek() || !suspendable() || !idle())
      return { ok: false, error: 'busy' };
    batch(() => {
      suspended.value = true;
      store.setSuspended(true);
    });
    return { ok: true };
  };

  const resume = (): void => {
    batch(() => {
      suspended.value = false;
      store.setSuspended(false);
    });
  };

  const resolveConflict = async (choice: 'reload' | 'keep') => {
    if (!conflict.peek()) return;
    if (choice === 'keep') {
      await saver.enqueue(async () => {
        if (!conflict.peek()) return;
        let text: string | null = null;
        try {
          text = await readMappingText();
        } catch (e) {
          // Unreadable (permission revoked): goes on as if the file had disappeared; if the
          // save also fails, the status says so.
          reportError('session.keep', e);
        }
        disk = {
          revision: (text === null ? null : readRevision(text)) ?? disk.revision,
          text,
          lastModified: await statMapping(),
        };
        // The disk now has the outside file: mine go over it, even if the pending change
        // was undone in the meantime.
        written = null;
        conflict.value = null;
        saver.schedule();
      });
      await saver.flush();
      return;
    }
    await saver.enqueue(async () => {
      if (!conflict.peek()) return;
      const modified = await statMapping();
      let loaded: LoadProjectResult;
      try {
        loaded = await loadProject(storage);
      } catch (e) {
        reportError('session.reload', e);
        conflict.value = { reloadFailed: true };
        return;
      }
      if (!loaded.ok) {
        reportError('session.reload', new Error(loaded.error));
        conflict.value = { reloadFailed: true };
        return;
      }
      await adopt(loaded, modified);
      conflict.value = null;
      await checkImages(true);
    });
  };

  return {
    storage,
    remember,
    folderCalls,
    store,
    actions,
    proposals,
    proposalActions,
    threads,
    people,
    peopleLookup: peopleNames,
    shared,
    who,
    threadActions,
    perspective,
    page,
    perspectiveActions,
    libraryIssues,
    components,
    catalogs,
    saveStatus: saver.status,
    backupSaved,
    conflict,
    reloads,
    watchable,
    sync,
    busy: () =>
      !closed &&
      (saver.status.peek() === 'saving' ||
        store.gestureActive.peek() ||
        proposals.writing()),
    resolveConflict,
    adoptProject,
    suspend,
    resume,
    suspended,

    async addImages(files, addOptions = {}) {
      const added: string[] = [];
      const failed: string[] = [];
      if (store.readOnly.value || store.reviewing.value || !store.project.value) {
        return { added, failed: files.map((f) => f.name) };
      }
      // One at a time: large photos decoded in parallel blow up memory.
      for (const file of files) {
        let path: string | null = null;
        try {
          const prepared = await prepareImage(file);
          path = await reserveImageFile(prepared.name);
          await putImage(path, prepared.data);
          stored.add(path);
          const result = actions.addContainer(
            { file: path, width: prepared.width, height: prepared.height },
            addOptions.center,
          );
          if (!result.ok) throw new Error(result.error);
          added.push(path);
        } catch (e) {
          reportError('session.addImage', e);
          failed.push(file.name);
          if (path && stored.delete(path)) {
            pendingFiles.delete(path);
            await storage.removeImage(path).catch(reportCleanupFailure);
          }
        } finally {
          if (path) reservedFiles.delete(path);
        }
      }
      // Expensive operation: saves without waiting for the debounce (see `saveNow`).
      if (added.length > 0) await saver.flush();
      return { added, failed };
    },

    async replaceImage(containerId, file, confirmAspectChange) {
      if (store.readOnly.value || store.reviewing.value || !store.project.value) {
        return 'failed';
      }
      // A container without a file has no file to replace.
      if (
        currentProject(store).containers.some(
          (i) => i.id === containerId && i.file === null,
        )
      ) {
        return 'failed';
      }
      let path: string | null = null;
      try {
        const prepared = await prepareImage(file);
        const image = currentProject(store).containers.find((i) => i.id === containerId);
        if (!image) return 'failed';
        const next = { width: prepared.width, height: prepared.height };
        if (!canReplaceImage(currentProject(store), containerId, next)) return 'locked';
        const sameAspect = isSameAspect(image, next);
        if (!sameAspect) {
          const from = { width: image.width, height: image.height };
          if (!(await confirmAspectChange({ from, to: next }))) return 'cancelled';
        }
        path = await reserveImageFile(prepared.name);
        await putImage(path, prepared.data);
        stored.add(path);
        const result = actions.replaceContainer(
          containerId,
          { file: path, ...next },
          { confirmAspectChange: !sameAspect },
        );
        if (!result.ok) throw new Error(result.error);
        await saver.flush();
        return 'replaced';
      } catch (e) {
        reportError('session.replaceImage', e);
        if (path && stored.delete(path)) {
          pendingFiles.delete(path);
          await storage.removeImage(path).catch(reportCleanupFailure);
        }
        return 'failed';
      } finally {
        if (path) reservedFiles.delete(path);
      }
    },

    pasteItems: (snapshot, target, onProgress, source) =>
      pasteWithFiles(
        () => distinctFiles(snapshot.containers),
        (files) => {
          const result = actions.pasteItems(
            snapshot,
            target,
            files,
            source !== undefined,
          );
          if (result.ok || source === undefined) return result;
          // A need that came up while the files were copied: the toast still names it.
          const need = actions.pasteNeeds(snapshot);
          return need === null ? result : { ...result, need };
        },
        onProgress,
        source && {
          read: (path) => source.readImage(path),
          refusal: () => {
            const need = actions.pasteNeeds(snapshot);
            return need === null ? null : { ok: false, error: need.code, need };
          },
        },
      ),

    duplicateItems: (refs, onProgress) =>
      pasteWithFiles(
        () => actions.filesOfDuplicate(refs),
        (files) => actions.duplicateItems(refs, files),
        onProgress,
      ),

    readImage: readStoredImage,

    flush: () => saver.flush(),

    async collectFiles() {
      const saved = (await saver.flush()).ok;
      const p = committedProject(store);
      const images = new Map<string, Blob>();
      const missingImages: string[] = [];
      for (const file of imageFileNames(p.containers)) {
        const blob = await storage.readImage(file);
        if (blob) images.set(file, blob);
        else missingImages.push(file);
      }
      // The other files of the library packages (the specialization's goes in `specs`).
      const specAssets = new Map<string, Blob>();
      for (const s of p.specializations) {
        const dir = packageDirOf(s.file);
        if (dir === null) continue;
        for (const path of await storage.listSpecDir(dir)) {
          if (path === s.file) continue;
          const blob = await storage.readSpecFile(path);
          if (blob) specAssets.set(path, blob);
        }
      }
      // The cited copy that the app does not read (`spec: null`: invalid, higher `formatVersion` or different
      // `id`) is not in `specFiles`: it goes in the zip as it is in storage (raw text,
      // unchanged). A copy that does not exist there stays out.
      const specs = specFiles(p);
      for (const s of p.specializations) {
        if (s.spec || specs.has(s.file)) continue;
        const raw = await storage.readSpec(s.file).catch((e: unknown) => {
          reportError('session.readSpec', e);
          return null;
        });
        if (raw !== null) specs.set(s.file, raw);
      }
      const iconPacks = await collectIconPacks(p);
      const withProposals = await proposals.collect();
      const withThreads = await threads.collect();
      const withPeople = await collectOwnPeople();
      return {
        mapping: serialize({ ...fileOf(p), revision: disk.revision }),
        images,
        specs,
        ...(specAssets.size > 0 ? { specAssets } : {}),
        ...(iconPacks.size > 0 ? { iconPacks } : {}),
        proposals: withProposals.proposals,
        proposalImages: withProposals.images,
        threads: withThreads,
        people: withPeople,
        missingImages,
        saved,
        snapshot: p,
      };
    },

    noteExported(snapshot) {
      exported = snapshot;
    },

    async close() {
      closed = true;
      stopWatching();
      await proposals.settled();
      await threads.settled();
      await shared.settled();
      await people.settled();
      people.dispose();
      // In the queue: waits for the check or reload in progress and writes the pending change.
      await saver.flush();
      saver.dispose();
      await localSync.dispose();
      perspective.dispose();
      page.dispose();
      components.dispose();
      catalogs.dispose();
      store.close();
    },
  };
}
