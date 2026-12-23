// Orchestrates the home screen and the open project: feature detection, opening and creating
// projects (folder, local, zip), export and closing. The recents live in `recents.ts`,
// saving on page exit in `pageLifecycle.ts` and the result types in `appResult.ts`
// (phase 8.4); this module re-exports what `Home` and the tests use from them.
import { quotedName } from '../model/quotedName';
import { signal, type Signal } from '@preact/signals';
import { NOTES_LIBRARY } from '../../libraries/notes';
import { t } from '../i18n';
import {
  applyBundledLibrary,
  bundledLibraryDiskFiles,
  createProject,
  hasBundledLibrary,
  updateBundledLibrary,
  deserialize,
  migrations,
  releaseRecentProjects,
  serialize,
  SCHEMA_VERSION,
  type DiscardedInherit,
  type DiscardedUrlTemplate,
  type Project,
  type RepairRecord,
} from '../model';
import { importExistingImages } from '../storage/existingImages';
import {
  createFolderStorage,
  ensureGitignore,
  findExistingImages,
  hasMappingFile,
  isFolderModeSupported,
  pickDirectory,
  type DirectoryHandleLike,
  type ExistingImage,
} from '../storage/folder';
import {
  countingDirectory,
  createFolderCalls,
  type FolderCalls,
} from '../storage/folderCalls';
import { prepareImage, readImageSize } from '../storage/imageImport';
import { loadProject, type InconsistentLoad } from '../storage/loadProject';
import { loadProposals } from '../storage/loadProposals';
import { loadPeople } from '../storage/loadPeople';
import { loadThreads } from '../storage/loadThreads';
import type { SnapshotStorage } from '../storage/git/snapshotStorage';
import { loadLibraryIssues, type LibraryIssues } from '../storage/specPackage';
import { requestPersistentStorage } from '../storage/local';
import {
  openLocalPerspectives,
  type LocalPerspectiveStore,
} from '../storage/localPerspectives';
import type { ProjectStorage, StorageKind } from '../storage/types';
import { readProjectZip, writeProjectZip, zipFileName } from '../storage/zip';
import type { DisplayImages } from '../store/displayImages';
import type { HistoryTarget } from '../store/historySession';
import { openLibraryPreview, type LibraryPreview } from '../store/libraryPreview';
import { peopleSourceOf, readSharedOnOpen } from '../store/sharedFolder';
import { openSession, type ProjectSession } from '../store/session';
import { sharedFolders } from '../storage/sharedFolders';
import {
  pickPackageDirectory,
  readPackageFromDirectory,
  readPackageFromZip,
  type PackageReadResult,
} from '../ui/specPackageImport';
import { reportError } from '../utils/report';
import { dismissBranchNotice } from '../store/banners';
import { displayImagesOf } from './displayImagesOf';
import {
  closeHistoryView,
  forgetProjectHistory,
  registerSwitchHooks,
} from './historyView';
import {
  err,
  guarded,
  inconsistentResult,
  ok,
  type AppErrorCode,
  type AppResult,
} from './appResult';
import { runFormat } from './formatRunner';
import type { HistoryViewState } from './historyCarry';
import { bindPageLifecycle } from './pageLifecycle';
import * as recents from './recents';
import { localLibrary, touchFolder } from './recents';

export type { AppErrorCode, AppResult, InconsistentProject } from './appResult';
export {
  closeHistoryView,
  historyView,
  openHistoryView,
  projectHistory,
} from './historyView';
export {
  deleteLocalProject,
  forgetFolder,
  localProjects,
  recentProjects,
  refreshLocalProjects,
  type FolderRelocation,
  type RecentFolderOpen,
  type RecentProject,
} from './recents';

export interface Features {
  /** File System Access API available (Folder mode). */
  readonly folder: boolean;
  /** IndexedDB available (Local + Zip mode). */
  readonly local: boolean;
  /** Page opened as a file: IndexedDB may not be reliable. */
  readonly fileProtocol: boolean;
}

export interface OpenProject {
  readonly kind: StorageKind;
  readonly session: ProjectSession;
  readonly display: DisplayImages<ImageBitmap>;
  /** Id in IndexedDB (local mode). */
  readonly localId: string | null;
  /**
   * Recents entry of the open folder (name and date updated on every save and on
   * close). Absent outside folder mode or with the folder outside the recents.
   */
  readonly folderId?: string;
  /** Local mode: there are changes since the last export. */
  readonly unexported: Signal<boolean>;
  /** Repairs made when opening an inconsistent project (empty or absent in the normal case). */
  readonly repaired?: readonly RepairRecord[];
  /** The project folder (folder mode only): the History window finds the repository from it. */
  readonly handle?: DirectoryHandleLike;
  /** Set on the History view's project (stage #3219): what it shows. Absent on a real project. */
  readonly history?: HistoryInfo;
}

/** What a History view shows (stage #3219, decision 9). */
export interface HistoryInfo {
  readonly target: HistoryTarget;
  /**
   * The synthetic proposal's id: a pair's diff, "Changes in this commit", or one commit's diff
   * against its parent (the commit view, see `isCommitView`). `null` only for a commit whose parent
   * cannot be read, which opens as a plain snapshot with no diff.
   */
  readonly proposalId: string | null;
  readonly storage: SnapshotStorage;
  /**
   * The state the view opens on (stage #3902): the wanted page, perspective, viewport, selection,
   * review side and filter, handed over from the view it replaces. Absent on the first open of a
   * project that is not mounted yet.
   */
  readonly carry?: { readonly wanted: HistoryViewState };
}

export const features = signal<Features | null>(null);
export const openProject = signal<OpenProject | null>(null);

/**
 * The new project is born with the notes library applied (like any library, removable
 * by the person). The package files go to storage together with the `mapping.json`
 * (`newProjectSpecFiles`).
 */
function newProject(name: string): Project {
  const blank = createProject({
    name,
    now: new Date().toISOString(),
    firstPage: { name: t('page.defaultName') },
  });
  return applyBundledLibrary(blank, NOTES_LIBRARY).project;
}

/** `specs/` files of a new project (`specs/notes/…`), to be written along with it. */
function newProjectSpecFiles(project: Project): Map<string, string> {
  return bundledLibraryDiskFiles(project, NOTES_LIBRARY);
}

/** Detects the features and loads the recents lists. Call once. */
export async function initApp(): Promise<void> {
  const folder = isFolderModeSupported();
  await recents.initRecents(folder);
  features.value = {
    folder,
    local: localLibrary() !== null,
    fileProtocol: location.protocol === 'file:',
  };
  bindPageLifecycle(() => openProject.value?.session);
}

/** The storage the session uses (with `copyId`) and the folder's recents entry. */
interface Bound {
  readonly storage: ProjectStorage;
  readonly folderId?: string;
}

/**
 * What to open. `storage` is the reading one; `bind` runs after reading and before the session
 * opens, on the normal path and on "Repair and open": it stores the folder in the recents (and
 * gives the `copyId`) or
 * marks the local project as used. Without `bind`, the session uses `storage` itself.
 */
interface OpenTarget {
  readonly storage: ProjectStorage;
  readonly localId: string | null;
  /** The folder call counter, which wraps the `storage` root (folder only). */
  readonly folderCalls?: FolderCalls;
  /** The project folder (folder mode only). */
  readonly handle?: DirectoryHandleLike;
  readonly bind?: (project: Project) => Promise<Bound>;
}

/** The opening, measured in the folder counter (`open`): from `loadProject` to the session ready. */
const measureOpen = <T>(target: OpenTarget, fn: () => Promise<T>): Promise<T> =>
  target.folderCalls ? target.folderCalls.measure('open', fn) : fn();

function openFromStorage(target: OpenTarget): Promise<AppResult> {
  return measureOpen(target, async () => {
    const loaded = await loadProject(target.storage);
    if (loaded.ok) return openLoaded(target, loaded.project, loaded);
    const { inconsistent } = loaded;
    if (!inconsistent) return err(loaded.error);
    return inconsistentResult(inconsistent.issues, inconsistent.repair, () =>
      measureOpen(target, () => openRepaired(target, inconsistent)),
    );
  });
}

let localPerspectives: Promise<LocalPerspectiveStore | null> | null = null;

/** The "Only me" perspectives database, opened once per app (`null` without IndexedDB). */
function localPerspectiveStore(): Promise<LocalPerspectiveStore | null> {
  return (localPerspectives ??= openLocalPerspectives());
}

/**
 * Binds (recents, `copyId`) and opens the session of the project already read. `text`: the
 * `mapping.json`
 * as it was read (`SessionOptions.loadedText`); `migratedFrom`: old schema (or repair), the
 * original goes to `backups/` before the first save.
 */
async function openLoaded(
  target: OpenTarget,
  loadedProject: Project,
  loaded: {
    readonly readOnly: boolean;
    readonly text: string;
    readonly migratedFrom: number | null;
    /** `urlTemplate` that the migration to schema 11 discarded; they go to Diagnostics. */
    readonly discardedUrlTemplates?: readonly DiscardedUrlTemplate[];
    /** Annotations that lost inheritance in the migration to schema 13; they go to Diagnostics. */
    readonly discardedInherit?: readonly DiscardedInherit[];
    readonly repaired?: readonly RepairRecord[];
    /** Library package problems (Diagnostics); without the field, the session starts without any. */
    readonly libraryIssues?: LibraryIssues;
  },
): Promise<AppResult> {
  const { localId, folderCalls } = target;
  const notes = withDefaultNotes(loadedProject, loaded);
  const project = notes.project;
  reportDiscardedUrlTemplates(loaded.discardedUrlTemplates ?? []);
  reportDiscardedInherit(loaded.discardedInherit ?? []);
  const meta = localId ? await localLibrary()?.get(localId) : undefined;
  const { storage, folderId } = target.bind
    ? await target.bind(project)
    : { storage: target.storage, folderId: undefined };
  const unexported = signal(meta?.unexported ?? false);
  // The "Only me" perspectives stay in this browser, by `project.id` (stage #659).
  const localStore = await localPerspectiveStore();
  const localInitial = localStore ? await localStore.load(project.project.id) : [];
  // The previous project's versions leave the model's rings before the new one fills them (stage #4157, decision 14).
  releaseRecentProjects();
  // The project's shared folder (stage #4378, decisions 20 and 28): the declaration and where this
  // computer finds the folder, read in the open's click so a dropped permission is asked for once.
  const sharedOpen = await readSharedOnOpen(storage, sharedFolders, {
    readOnly: loaded.readOnly,
    fromClick: true,
  });
  const peopleSource = peopleSourceOf(sharedOpen, storage, sharedFolders);
  const session = openSession({
    storage,
    project,
    readOnly: loaded.readOnly,
    loadedText: loaded.text,
    ...(notes.staged.length === 0 ? {} : { stagedPackages: notes.staged }),
    ...(notes.supersededDirs.length === 0
      ? {}
      : { supersededPackageDirs: notes.supersededDirs }),
    ...(loaded.migratedFrom === null
      ? {}
      : { migratedFrom: { version: loaded.migratedFrom, text: loaded.text } }),
    ...(loaded.libraryIssues === undefined
      ? {}
      : { libraryIssues: loaded.libraryIssues }),
    folderCalls: folderCalls ?? null,
    localPerspectives: { store: localStore, initial: localInitial },
    proposals: await loadProposals(storage),
    threads: await loadThreads(storage),
    ...(peopleSource.storage === null
      ? {}
      : { people: await loadPeople(peopleSource.storage, peopleSource.prefix) }),
    ...(target.handle === undefined
      ? {}
      : {
          sharedFolder: {
            open: sharedOpen,
            folders: sharedFolders,
            projectFolder: target.handle,
          },
        }),
    prepareImage,
    // Wrote the `mapping.json` (with content that has not yet left in a zip), a `proposal.json` or a
    // thread (`comments/`):
    // there is work to export. `markExported` clears it; IndexedDB keeps the same flag. In a folder,
    // the recents row follows the name and the last use, like the local project's (R2).
    onChanged: () => {
      unexported.value = true;
      const name = session.store.project.peek()?.project.name;
      if (folderId !== undefined && name !== undefined) void touchFolder(folderId, name);
    },
    // Files changed from outside: the stored bitmap is of the old content.
    onImagesChanged: (paths) => {
      for (const path of paths) display.invalidate(path);
    },
  });
  const display = displayImagesOf(session);
  // A branch notice belongs to the project it came from; a switch sets its own after the reopen.
  dismissBranchNotice();
  openProject.value = {
    kind: storage.kind,
    session,
    display,
    localId,
    ...(target.handle === undefined ? {} : { handle: target.handle }),
    ...(folderId === undefined ? {} : { folderId }),
    unexported,
    repaired: loaded.repaired ?? [],
  };
  return ok(undefined);
}

/** The schema version from which the notes library exists (v13). */
const NOTES_SINCE_SCHEMA = 13;

/**
 * A project opened from a schema older than 13 gets the notes library on opening, before
 * entering the store (no undo entry): the package goes to the session cache and the first
 * save writes `specs/notes/` along with the `mapping.json` and the migration backup. A project already
 * at v13 (without the library because the person removed it, or created without it) stays as it is;
 * so does a read-only one. A copy older than the built-in version (the former `notas` id at any
 * version, or `notes` below 8) is updated the same way (stage #3136, decisions 21 and 28), and the
 * first save also removes `specs/notas/`.
 */
function withDefaultNotes(
  project: Project,
  loaded: { readonly readOnly: boolean; readonly migratedFrom: number | null },
): {
  readonly project: Project;
  readonly staged: readonly {
    readonly spec: { readonly id: string; readonly version: number };
    readonly files: ReadonlyMap<string, string>;
  }[];
  /** Package folders the project left (`specs/notas/`): the first save removes them. */
  readonly supersededDirs: readonly string[];
} {
  if (loaded.readOnly) return { project, staged: [], supersededDirs: [] };
  try {
    // A copy older than the built-in one (a `notas` copy at any version, or `notes` below 8) is
    // updated to it: the id change, the chain and each note's size into its fields.
    if (hasBundledLibrary(project, NOTES_LIBRARY)) {
      const updated = updateBundledLibrary(project, NOTES_LIBRARY);
      if (updated === null) return { project, staged: [], supersededDirs: [] };
      return {
        project: updated.project,
        staged: [{ spec: updated.spec, files: updated.packageFiles }],
        supersededDirs: updated.supersededDir === null ? [] : [updated.supersededDir],
      };
    }
    if (loaded.migratedFrom === null || loaded.migratedFrom >= NOTES_SINCE_SCHEMA) {
      return { project, staged: [], supersededDirs: [] };
    }
    const applied = applyBundledLibrary(project, NOTES_LIBRARY);
    return {
      project: applied.project,
      staged: [{ spec: applied.spec, files: applied.packageFiles }],
      supersededDirs: [],
    };
  } catch (e) {
    // The notes library cannot prevent the project from opening.
    reportError('open.notes', e);
    return { project, staged: [], supersededDirs: [] };
  }
}

/**
 * Records in Diagnostics what the migration to schema 11 discarded: the address of the
 * files left the project and became the specialization's (`platforms[].repo`). A
 * single entry, with the discarded platforms and models.
 */
function reportDiscardedUrlTemplates(discarded: readonly DiscardedUrlTemplate[]): void {
  if (discarded.length === 0) return;
  reportError(
    'open.migration',
    t('migration.v11.discardedUrlTemplate', {
      platforms: discarded.map((d) => quotedName(d.platform)).join(', '),
      templates: discarded.map((d) => quotedName(d.urlTemplate)).join(', '),
    }),
  );
}

/**
 * Records in Diagnostics what the migration to schema 13 stopped inheriting: the annotation no
 * longer applies to descendant markings. A single entry, with the count and the markings.
 */
function reportDiscardedInherit(discarded: readonly DiscardedInherit[]): void {
  if (discarded.length === 0) return;
  // By the 8-character code: the text is copied from Settings › About, which carries no names.
  const markings = [...new Set(discarded.map((d) => d.markingId.slice(0, 8)))].join(', ');
  reportError(
    'open.migration',
    t('migration.v13.discardedInherit', { count: discarded.length, markings }),
  );
}

/** One line per repair, for Diagnostics (e.g. `made-root marking MN "Name" (missing-parent)`). */
function describeRepairs(records: readonly RepairRecord[]): string {
  return records
    .map(
      (r) =>
        `${r.action} ${r.entity} ${r.id}${r.name === undefined ? '' : ` ${quotedName(r.name)}`} (${r.code})`,
    )
    .join('; ');
}

/**
 * Opens the repaired project. Nothing is written now: the session keeps the original in `backups/`
 * (same mechanism as the migration) and writes the repaired one on the first save.
 */
async function openRepaired(target: OpenTarget, { repair, text }: InconsistentLoad) {
  reportError(
    'open.repair',
    t('open.repairLog', {
      count: repair.repaired.length,
      repairs: describeRepairs(repair.repaired),
    }),
  );
  return openLoaded(target, repair.project, {
    readOnly: repair.readOnly,
    text,
    migratedFrom: repair.migratedFrom ?? SCHEMA_VERSION,
    discardedUrlTemplates: repair.discardedUrlTemplates,
    discardedInherit: repair.discardedInherit,
    repaired: repair.repaired,
    libraryIssues: await loadLibraryIssues(target.storage, repair.project),
  });
}

// ---- Local mode (IndexedDB) ----

export function createLocalProject(name: string): Promise<AppResult> {
  return guarded(async () => {
    const library = localLibrary();
    if (!library) return err('storage-failed');
    const id = crypto.randomUUID();
    const project = newProject(name.trim() || t('project.untitled'));
    await library.create(id, {
      mapping: serialize(project),
      images: new Map(),
      specs: newProjectSpecFiles(project),
      proposals: new Map(),
      proposalImages: new Map(),
      threads: new Map(),
    });
    void requestPersistentStorage();
    return openFromStorage({ storage: library.open(id), localId: id });
  });
}

export function openLocalProject(id: string): Promise<AppResult> {
  return guarded(async () => {
    const library = localLibrary();
    if (!library) return err('storage-failed');
    void requestPersistentStorage();
    const storage = library.open(id);
    // Opening counts as use, for the recents order (also "Repair and open", R4).
    return openFromStorage({
      storage,
      localId: id,
      bind: async () => {
        await recents.markLocalOpened(id);
        return { storage };
      },
    });
  });
}

/** Imports a zip into IndexedDB as a new local project and opens it. */
export function importZip(file: Blob): Promise<AppResult> {
  return guarded(async () => {
    const target = localLibrary();
    if (!target) return err('storage-failed');
    const read = await readProjectZip(file);
    if (!read.ok) return err(read.error);
    const parsed = deserialize(
      read.files.mapping,
      migrations,
      read.files.specs,
      t('page.defaultName'),
    );
    const create = async () => {
      const id = crypto.randomUUID();
      await target.create(id, read.files, { unexported: false });
      void requestPersistentStorage();
      return openFromStorage({ storage: target.open(id), localId: id });
    };
    if (!parsed.ok) {
      const { error, repair } = parsed;
      if (error.code !== 'invariant-violation' || !repair) return err(error.code);
      // The local project is only created if the repair is accepted; refusing leaves no trace.
      return inconsistentResult(error.issues, repair, async () => {
        const opened = await create();
        return opened.ok || !opened.inconsistent?.repair
          ? opened
          : opened.inconsistent.repair();
      });
    }
    return create();
  });
}

// ---- Folder mode (File System Access API) ----

export type FolderInspection =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'opened' }
  | {
      readonly kind: 'needs-setup';
      readonly handle: DirectoryHandleLike;
      readonly images: readonly ExistingImage[];
    };

/** Picks a folder: opens its project or asks to create one (without `mapping.json`). */
export function openFolder(): Promise<AppResult<FolderInspection>> {
  return guarded<FolderInspection>(async () => {
    const handle = await pickDirectory();
    if (!handle) return ok({ kind: 'cancelled' });
    if (!(await hasMappingFile(handle))) {
      return ok({
        kind: 'needs-setup',
        handle,
        images: await findExistingImages(handle),
      });
    }
    const opened = await openFolderHandle(handle);
    return opened.ok ? ok({ kind: 'opened' }) : opened;
  });
}

/**
 * The folder as the opening target: read without `copyId`; before the session opens (also in
 * "Repair and open"), it is stored in the recents and the session receives the storage with the copy.
 * `replaceId`: the recents entry that now points to this folder ("Locate").
 */
const folderTarget = (handle: DirectoryHandleLike, replaceId?: string): OpenTarget => {
  // The counter wraps the root once: the reading storage, the session's and its measurements
  // use the same one.
  const folderCalls = createFolderCalls();
  const root = countingDirectory(handle, folderCalls);
  return {
    storage: createFolderStorage(root),
    localId: null,
    folderCalls,
    handle,
    bind: async (project) => {
      const { folderId, copyId } = await recents.rememberFolder(
        handle,
        project.project.name,
        replaceId,
      );
      return {
        storage: createFolderStorage(root, { copyId }),
        ...(folderId === null ? {} : { folderId }),
      };
    },
  };
};

const openFolderHandle = (handle: DirectoryHandleLike, replaceId?: string) =>
  openFromStorage(folderTarget(handle, replaceId));

/** Reopens a folder from the recents. Call straight from the click (see `recents.openRecentFolder`). */
export const openRecentFolder = (id: string, trace?: recents.ReopenSteps) =>
  recents.openRecentFolder(id, openFolderHandle, trace);

/** "Locate folder…" (see `recents.relocateFolder`). */
export const relocateFolder = (id: string) =>
  recents.relocateFolder(id, openFolderHandle);

/**
 * Creates the project in the folder, importing the images that were already in it. If a `mapping.json`
 * appeared after the dialog (before importing or before saving), it creates nothing: it opens the
 * project that is already there and returns `existing: true` for the screen to notify.
 */
export function createFolderProject(
  handle: DirectoryHandleLike,
  name: string,
  images: readonly ExistingImage[],
): Promise<AppResult<{ skipped: readonly string[]; existing?: true }>> {
  return guarded(async () => {
    const openExisting = async () => {
      const opened = await openFolderHandle(handle);
      return opened.ok ? ok({ skipped: [], existing: true as const }) : opened;
    };
    if (await hasMappingFile(handle)) return openExisting();
    // The same target (and counter) as the session that opens at the end: creation already counts on it.
    const target = folderTarget(handle);
    const { storage } = target;
    const imported = await importExistingImages(
      storage,
      newProject(name.trim() || handle.name),
      images,
      { readSize: readImageSize, newId: () => crypto.randomUUID() },
    );
    const mappingText = serialize(imported.project);
    // The dialog and import window: recheck before writing anything.
    if (await hasMappingFile(handle)) return openExisting();
    // The notes library package before the `mapping.json` that cites it.
    for (const [path, text] of newProjectSpecFiles(imported.project)) {
      await storage.writeSpecFile(path, text);
    }
    await storage.saveMapping(mappingText);
    // For whoever versions the folder with git: migration backups do not enter the repository.
    await ensureGitignore(handle).catch((e: unknown) =>
      reportError('folder.gitignore', e),
    );
    // The folder may already have proposals (e.g. restored from git without the mapping.json): opening
    // reads them, as in any folder.
    await measureOpen(target, () =>
      openLoaded(target, imported.project, {
        readOnly: false,
        text: mappingText,
        migratedFrom: null,
      }),
    );
    return ok({ skipped: imported.skipped });
  });
}

// ---- Open project ----

export interface ExportedProject {
  readonly file: File;
  /** Project images that were not in storage and were left out of the zip. */
  readonly missingImages: readonly string[];
  /** `false` with the save in error: the zip carries what storage does not have yet. */
  readonly saved: boolean;
}

// Last zip generated: only counts as exported in `markExported`, when the file left (8.7).
let pendingExport: { session: ProjectSession; snapshot: Project } | null = null;

/** Generates the zip of the open project. */
export function buildExport(): Promise<AppResult<ExportedProject>> {
  return guarded(async () => {
    const current = openProject.value;
    const project = current?.session.store.project.value;
    if (!current || !project) return err('not-found');
    const files = await current.session.collectFiles();
    pendingExport = { session: current.session, snapshot: files.snapshot };
    const blob = await writeProjectZip(files);
    return ok({
      file: new File(
        [blob],
        zipFileName(project.project.name, t('export.defaultZipName')),
        {
          type: 'application/zip',
        },
      ),
      missingImages: files.missingImages,
      saved: files.saved,
    });
  });
}

/** The zip generated by `buildExport` left (saved or shared). */
export async function markExported(): Promise<void> {
  const current = openProject.value;
  if (!current) return;
  if (pendingExport?.session === current.session) {
    current.session.noteExported(pendingExport.snapshot);
    pendingExport = null;
  }
  if (!current.localId) return;
  current.unexported.value = false;
  try {
    await localLibrary()?.setUnexported(current.localId, false);
  } catch (e) {
    // The indicator reappears on the next opening; nothing is lost.
    reportError('local.setUnexported', e);
  }
}

export async function closeProject(): Promise<void> {
  const current = openProject.value;
  if (!current) return;
  // Closing the project closes the History view and its state (stage #3219, decision 9).
  await closeHistoryView();
  forgetProjectHistory(current);
  const name = current.session.store.project.peek()?.project.name;
  dismissBranchNotice();
  openProject.value = null;
  pendingExport = null;
  current.display.dispose();
  try {
    await current.session.close();
  } finally {
    releaseRecentProjects();
    if (current.folderId !== undefined && name !== undefined) {
      await touchFolder(current.folderId, name);
    }
    await Promise.all([recents.refreshLocalProjects(), recents.refreshRecentFolders()]);
  }
}

/** What `reopenAfterSwitch` found in the folder after a branch switch or a Discard merge. */
export type ReopenAfterSwitch =
  | { readonly status: 'opened'; readonly project: Project }
  /** The target's project could not be opened: the project is closed (the open's usual error is reported). */
  | { readonly status: 'failed'; readonly error: AppErrorCode };

/**
 * Opens the project again from the same folder after a branch switch (#5063, decision 17) or Discard merge: as
 * **Open folder** does, then it replaces `previous`, whose History view, History state, display and
 * suspended session (nothing left to save) are released. The undo history of the new session is empty.
 * If the target's project cannot be opened, the project closes and the failure is returned.
 */
export async function reopenAfterSwitch(
  previous: OpenProject,
): Promise<ReopenAfterSwitch> {
  // The files were already rewritten: whatever goes wrong, the stale suspended project must not stay open.
  const fail = async (error: AppErrorCode): Promise<ReopenAfterSwitch> => {
    await closeProject();
    return { status: 'failed', error };
  };
  if (previous.handle === undefined) return fail('not-found');
  await closeHistoryView();
  const opened = await openFolderHandle(previous.handle);
  if (!opened.ok) return fail(opened.error);
  forgetProjectHistory(previous);
  previous.display.dispose();
  await previous.session
    .close()
    .catch((e: unknown) => reportError('session.closeAfterSwitch', e));
  const project = openProject.peek()?.session.store.project.peek();
  return project ? { status: 'opened', project } : fail('not-found');
}

registerSwitchHooks({
  reopen: reopenAfterSwitch,
  close: () => closeProject(),
  current: () => openProject.peek(),
});

// ---- Library Catalog, without a project (Library stage, B5) ----

/** The library open on the Catalog screen; `null` when there is none. Nothing of it is written. */
export const openLibrary = signal<LibraryPreview | null>(null);

export type LibrarySource =
  { readonly kind: 'folder' } | { readonly kind: 'zip'; readonly file: Blob };

export type LibraryOpenResult =
  | { readonly kind: 'opened' }
  /** The user cancelled the folder picker. */
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly reason: 'too-big' | 'empty' | 'unreadable' };

/**
 * Reads the package (folder or zip) into memory and opens the Catalog. A package with
 * validation errors opens anyway (the problems appear at the top of the screen); only what
 * cannot be read (too large, empty, invalid zip) fails.
 */
export async function openLibraryPackage(
  source: LibrarySource,
): Promise<LibraryOpenResult> {
  let read: PackageReadResult;
  try {
    if (source.kind === 'folder') {
      const handle = await pickPackageDirectory();
      if (!handle) return { kind: 'cancelled' };
      read = await readPackageFromDirectory(handle);
    } else {
      read = await readPackageFromZip(source.file);
    }
  } catch (e) {
    reportError('library.read', e);
    return { kind: 'failed', reason: 'unreadable' };
  }
  if (!read.ok) return { kind: 'failed', reason: read.reason };
  try {
    const preview = openLibraryPreview(read.files, { run: runFormat });
    openLibrary.value?.dispose();
    openLibrary.value = preview;
    return { kind: 'opened' };
  } catch (e) {
    reportError('library.open', e);
    return { kind: 'failed', reason: 'unreadable' };
  }
}

/** Closes the library Catalog and removes the package fonts from the document. */
export function closeLibrary(): void {
  openLibrary.value?.dispose();
  openLibrary.value = null;
}
