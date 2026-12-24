import { effect, signal } from '@preact/signals';
import { packageDirOf, type Project } from '../model';
import { commitSubject, shortHash, type HistoryEntry } from '../storage/git/history';
import { canInflate } from '../storage/git/inflate';
import type { GitRepo } from '../storage/git/repo';
import type { SnapshotFiles } from '../storage/git/snapshotStorage';
import { gitRepoFolders } from '../storage/gitRepoFolders';
import type { ProjectStorage } from '../storage/types';
import { createGitHistory, sourceOfEntry, type GitHistory } from '../store/gitHistory';
import {
  restoreHistoryVersion,
  type RestoreHistoryResult,
  type RestoreSource,
} from '../store/historyRestore';
import {
  openHistorySession,
  type HistorySource,
  type HistoryTarget,
} from '../store/historySession';
import { enterHistoryLayout, leaveHistoryLayout } from '../store/toolWindows';
import { err, guarded, ok, type AppResult } from './appResult';
import { displayImagesOf } from './displayImagesOf';
import { reportError } from '../utils/report';
import type { HistoryInfo, OpenProject, ReopenAfterSwitch } from './controller';
import { nextWanted, viewSourceOf, type HistoryViewState } from './historyCarry';

// The History view (stage #3219, GH3, decision 9): a read-only session over a commit or a pair,
// next to the open project, whose session stays alive and keeps saving.

/**
 * The History view, as the project `App` renders instead of the open one; `null` when there is
 * none. Its `history` field says what it shows.
 */
export const historyView = signal<OpenProject | null>(null);

/**
 * What a branch switch needs of the controller (stage #5063, decision 17): the controller registers it
 * when it loads, so this module imports nothing from it at run time.
 */
let switchHooks: {
  readonly reopen: (previous: OpenProject) => Promise<ReopenAfterSwitch>;
  readonly close: () => Promise<void>;
  /** The project open now, so a restore that finishes after a switch can tell (stage #5290, F1). */
  readonly current: () => OpenProject | null;
} | null = null;

export function registerSwitchHooks(hooks: NonNullable<typeof switchHooks>): void {
  switchHooks = hooks;
}

const histories = new WeakMap<OpenProject, GitHistory>();
const stoppers = new WeakMap<OpenProject, () => void>();

// What the History views carry from one target to the next (stage #3902): the WANTED state per open
// project, in memory only (nothing is written to this browser). It is seeded from the project's
// editor on the first open, follows what the person does in each view, and is dropped on "Back to
// the project" and when the project closes.
const wantedStates = new WeakMap<OpenProject, HistoryViewState>();
/** The project a History view belongs to, so closing the view can drop that project's memory. */
const baseOfView = new WeakMap<OpenProject, OpenProject>();

/**
 * The wanted state for the view that is about to replace `previous` (or open for the first time):
 * the state of the view being replaced (or of the project's editor, the seed) against what the carry
 * applied there. `null` when nothing can be read (no editor mounted yet and no memory).
 */
function wantedFor(
  base: OpenProject,
  previous: OpenProject | null,
): HistoryViewState | null {
  const remembered = wantedStates.get(base) ?? null;
  const capture = (previous ? viewSourceOf(previous) : viewSourceOf(base))?.();
  if (!capture) return remembered;
  const wanted = nextWanted(remembered, capture.applied, capture.current);
  wantedStates.set(base, wanted);
  return wanted;
}

/** The files of the open project's folder as a snapshot reads them (Uncommitted changes, decision 11). */
export function workingFilesOf(
  storage: ProjectStorage,
  project: () => Project | null,
): SnapshotFiles {
  /** The package folders of the open project's specializations (`specs/<folder>`). */
  const packageDirs = (): string[] => {
    const dirs = (project()?.specializations ?? []).map((s) => packageDirOf(s.file));
    return [...new Set(dirs.filter((d): d is string => d !== null))].sort();
  };
  return {
    readFile: (path) =>
      path.startsWith('images/')
        ? storage.readImage(path)
        : path.startsWith('specs/')
          ? storage.readSpecFile(path)
          : Promise.resolve(null),
    async listFiles(dir) {
      if (dir === 'images') return [...(await storage.listImages())].sort();
      // `specs` as a whole: the storage lists one package folder at a time.
      if (dir === 'specs') {
        const lists = await Promise.all(packageDirs().map((d) => storage.listSpecDir(d)));
        return lists.flat().sort();
      }
      return dir.startsWith('specs/') ? [...(await storage.listSpecDir(dir))].sort() : [];
    },
  };
}

/**
 * The History state of the open project, or `null` when it has none: only a folder project has a
 * History, and only where `showDirectoryPicker` and `DecompressionStream` exist (decision 14).
 */
export function projectHistory(open: OpenProject): GitHistory | null {
  if (open.handle === undefined || open.history !== undefined) return null;
  if (!gitRepoFolders.supported() || !canInflate()) return null;
  let history = histories.get(open);
  if (history === undefined) {
    const { session } = open;
    history = createGitHistory({
      projectId: session.store.project.peek()?.project.id ?? '',
      projectHandle: open.handle,
      folders: gitRepoFolders,
      openProject: session.store.committed,
      workingFiles: workingFilesOf(session.storage, () => session.store.committed.peek()),
      flush: () => session.flush(),
      switch: {
        suspend: () => session.suspend(),
        resume: () => session.resume(),
        project: () => session.store.committed.peek(),
        reopen: () =>
          switchHooks?.reopen(open) ??
          Promise.resolve<ReopenAfterSwitch>({ status: 'failed', error: 'not-found' }),
        close: () => switchHooks?.close() ?? Promise.resolve(),
      },
      merge: {
        proposals: session.proposals,
        adoptProject: (project) => session.adoptProject(project),
      },
    });
    histories.set(open, history);
    stoppers.set(open, syncView(open, history));
    // Connect now, not when the window first opens: the merge in progress (status bar, review bar)
    // is read from it. The lookup only reads; a repository folder that needs a click stays in
    // `permission` and the window asks. Deferred, as this runs during render.
    const created = history;
    queueMicrotask(() => {
      if (
        histories.get(open) === created &&
        created.connection.peek().status === 'idle'
      ) {
        void created.connect();
      }
    });
  }
  return history;
}

/**
 * Keeps the History view in step with the History window's selection (decision 10): a target opens
 * its view, no target (or "Back to the project", which clears the selection) closes it. It lives
 * with the project's History state, not with the window, so closing the window keeps the view.
 */
export function syncView(base: OpenProject, history: GitHistory): () => void {
  let showing = false;
  let shown = '';
  return effect(() => {
    const target = history.target.value;
    // `repo()` is not a signal: it changes together with the connection.
    void history.connection.value;
    const repo = history.repo();
    if (target !== null && repo !== null) {
      // `target` is rebuilt whenever the rows load more; reopen only for another selection.
      const key = targetKey(target, repo);
      if (showing && key === shown) return;
      showing = true;
      shown = key;
      void openHistoryView(base, repo, target).then((result) => {
        // Nothing opened: drop the selection so no row looks pressed for a view that is not there
        // (the row itself says "unreadable", with the reason).
        if (shown !== key) return;
        if (!result.ok || result.value.unreadable !== undefined) {
          // A failed open must not leave `shown` claiming a view that is not there: the same row
          // could never be tried again.
          if (!result.ok) {
            showing = false;
            shown = '';
          }
          history.clearSelection();
        }
      });
    } else if (showing) {
      showing = false;
      shown = '';
      void closeHistoryView();
    }
  });
}

/**
 * The commit view (stage #4338, HC2, decision 10): a History view of one commit that has its diff
 * against its parent. It shows the commit at After with no Both/Before/After selector.
 */
export function isCommitView(info: HistoryInfo | undefined): boolean {
  return (
    info !== undefined && info.target.kind === 'snapshot' && info.proposalId !== null
  );
}

/** Identifies what a target shows: the same key means the open view is still the right one. */
function targetKey(target: HistoryTarget, repo: GitRepo): string {
  const repoId = repoIds.get(repo) ?? repoIds.set(repo, ++repoCount).get(repo);
  return `${repoId}|${selectionKey(target)}`;
}

/** What the person selected, whatever repository object reads it. */
function selectionKey(target: HistoryTarget): string {
  const side = (source: HistorySource | 'empty'): string =>
    source === 'empty' ? 'empty' : `${source.id}/${source.tree ?? ''}/${source.at}`;
  // A commit's parent is part of what it shows: a diff against it, against nothing, or no diff.
  const parent =
    target.kind === 'snapshot' && target.parent ? `|${side(target.parent)}` : '';
  return target.kind === 'snapshot'
    ? `s|${side(target.source)}${parent}`
    : `c|${side(target.before)}|${side(target.after)}`;
}

const repoIds = new WeakMap<GitRepo, number>();
let repoCount = 0;

/** Closing the project drops its History state. */
export function forgetProjectHistory(open: OpenProject): void {
  wantedStates.delete(open);
  stoppers.get(open)?.();
  stoppers.delete(open);
  histories.get(open)?.dispose();
  histories.delete(open);
}

/** Counts the opens, so the last selection wins when two overlap. */
let opens = 0;

/** Releases a view: its bitmaps and its session. A failure to close is logged, never thrown. */
async function release(view: OpenProject): Promise<void> {
  view.display.dispose();
  try {
    await view.session.close();
  } catch (error) {
    reportError('history.close', error);
  }
}

/**
 * Opens the History view of `base` for a selection (`GitHistory.target`); it replaces the one that
 * is open. An unreadable commit gives `unreadable` with the reason, and the current view stays.
 */
export function openHistoryView(
  base: OpenProject,
  repo: GitRepo,
  target: HistoryTarget,
): Promise<AppResult<{ readonly unreadable?: string }>> {
  return guarded(async () => {
    if (base.history !== undefined) return err('not-found');
    const mine = ++opens;
    const opened = await openHistorySession(
      { repo, ...(base.handle === undefined ? {} : { folderName: base.handle.name }) },
      target,
    );
    if (!opened.ok) return ok({ unreadable: opened.reason });
    const info = { target, proposalId: opened.proposalId, storage: opened.storage };
    const next: OpenProject = {
      kind: 'folder',
      session: opened.session,
      display: displayImagesOf(opened.session),
      localId: null,
      unexported: signal(false),
      history: info,
    };
    // A newer selection (or "Back to the project") came in while this one opened: it wins.
    if (mine !== opens) {
      await release(next);
      return ok({});
    }
    const previous = historyView.peek();
    clearRestoreStatusFor(previous?.history?.target, target);
    // The view's state is read right before it is replaced, so the person's last change counts.
    const wanted = wantedFor(base, previous);
    const shown: OpenProject =
      wanted === null ? next : { ...next, history: { ...info, carry: { wanted } } };
    baseOfView.set(shown, base);
    // The first view puts Changes in the left column; the next ones keep what the person left.
    if (!previous) enterHistoryLayout();
    historyView.value = shown;
    if (previous) await release(previous);
    return ok({});
  });
}

/** "Back to the project": the History view goes away and the open project is shown again. */
export async function closeHistoryView(): Promise<void> {
  opens++;
  const view = historyView.peek();
  if (!view) return;
  historyView.value = null;
  leaveHistoryLayout();
  clearRestoreStatus();
  const base = baseOfView.get(view);
  if (base) wantedStates.delete(base);
  await release(view);
}

// Restoring a version (stage #3229, GR3, decisions 8 and 9): the History view's three entry points
// call `restoreFromHistory`; the proposal is written by `restoreHistoryVersion` (GR1), and on success
// the view closes and the open project's review opens on it.

/** What the last restore says: nothing, running, "the same as the project", or why it failed. */
export type RestoreStatus =
  | { readonly status: 'idle' }
  | { readonly status: 'running' }
  | { readonly status: 'same' }
  | { readonly status: 'failed'; readonly error: RestoreFailure };

/** Why a restore failed: the errors of `restoreHistoryVersion` and the two the app adds. */
export type RestoreFailure =
  | Exclude<Extract<RestoreHistoryResult, { ok: false }>['error'], 'nothing-to-restore'>
  /** The commit could not be found in the repository. */
  | 'not-found'
  /** Something threw. */
  | 'unexpected';

const IDLE: RestoreStatus = { status: 'idle' };

/** The restore's status line (History bar, or History window when no view is open). */
export const restoreStatus = signal<RestoreStatus>(IDLE);

/** A review to open: its proposal and, for a merge with no conflict, the revision to wait for. */
export interface RestoredHandOff {
  readonly id: string;
  /** The review is built only once the committed project has this revision or a later one (#5294). */
  readonly revision?: number;
}

/**
 * The proposal a restore just created, until the open project's editor opens its review (the
 * one-shot signal `RestoredReview` consumes).
 */
export const restoredProposal = signal<RestoredHandOff | null>(null);

/**
 * Opens the review on a merge proposal that "Prepare merge" just wrote (stage #4763, GW5, decision
 * 25): the same hand-off as a restore's, through the one-shot `restoredProposal`.
 */
export function openMergeReview(
  base: OpenProject | null,
  proposalId: string,
  revision?: number,
): void {
  restoredProposal.value = { id: proposalId, revision };
  if (base) leaveHistoryView(base);
}

/**
 * Another selection: what the last restore said (no change, an error) is about the old one. The same
 * one opening again (the History connection came back) keeps it.
 */
function clearRestoreStatusFor(
  before: HistoryTarget | undefined,
  after: HistoryTarget,
): void {
  if (!before || selectionKey(before) !== selectionKey(after)) clearRestoreStatus();
}

/** Forgets the last result; a restore still running keeps saying so. */
function clearRestoreStatus(): void {
  if (restoreStatus.peek().status !== 'running') restoreStatus.value = IDLE;
}

/** The side a restore takes: the snapshot, or the comparison's Before; `null` when it has none. */
export function restoreSideOf(target: HistoryTarget): HistorySource | null {
  const side = target.kind === 'snapshot' ? target.source : target.before;
  // The working copy has no commit, and a root commit's Before is the empty project.
  return side === 'empty' || side.tree === null ? null : side;
}

/** Why the restore is off: one is running, the open project is read-only, or it reviews a proposal; `null` when it can run. */
export function restoreBlockedBy(
  base: OpenProject,
): 'running' | 'read-only' | 'reviewing' | null {
  if (restoreStatus.value.status === 'running') return 'running';
  if (base.session.store.readOnly.value) return 'read-only';
  return base.session.store.reviewing.value ? 'reviewing' : null;
}

/** A row of the list as a side that can be restored; `null` for one whose folder is not in the commit. */
export function restoreSourceOfEntry(entry: HistoryEntry): RestoreSource | null {
  const source = sourceOfEntry(entry);
  if (source.tree === null) return null;
  return { ...source, hash: entry.hash, subject: commitSubject(entry.commit.message) };
}

/** The full hash of a 7-character one: from the listed rows, their parents, or `HEAD`. */
async function fullHashOf(
  repo: GitRepo,
  id: string,
  rows: readonly HistoryEntry[],
): Promise<string | null> {
  for (const row of rows) {
    const hit = [row.hash, ...row.commit.parents].find((h) => shortHash(h) === id);
    if (hit !== undefined) return hit;
  }
  const { hash } = await repo.readHead();
  return hash !== null && shortHash(hash) === id ? hash : null;
}

/**
 * A side of the History bar (a snapshot, or a comparison's Before, which can be a parent or
 * `HEAD` that is not a listed row) with its full hash and subject; `null` when the commit is not found.
 */
export async function restoreSourceOfSide(
  repo: GitRepo,
  side: HistorySource,
  rows: readonly HistoryEntry[],
): Promise<RestoreSource | null> {
  const hash = await fullHashOf(repo, side.id, rows);
  const commit = hash === null ? null : await repo.readCommit(hash);
  if (hash === null || commit === null) return null;
  return { ...side, hash, subject: commitSubject(commit.message) };
}

/** What a failed or empty result says in the status line. */
function statusOf(result: RestoreHistoryResult): RestoreStatus {
  if (result.ok) return IDLE;
  if (result.error === 'nothing-to-restore') return { status: 'same' };
  return { status: 'failed', error: result.error };
}

/** "Back to the project": the selection ends and the controller closes the view. */
export function leaveHistoryView(base: OpenProject): void {
  const history = projectHistory(base);
  if (history) history.clearSelection();
  else void closeHistoryView();
}

/**
 * Restores `source` (decision 8): writes the restore proposal in the open project and, on success,
 * closes the History view and hands the proposal to the editor's review (decision 9). Anything
 * else is the status line's: nothing is written to the project, and no dialog opens.
 */
export async function restoreFromHistory(
  base: OpenProject,
  repo: GitRepo,
  source: RestoreSource,
): Promise<void> {
  if (restoreBlockedBy(base) !== null) return;
  restoreStatus.value = { status: 'running' };
  let result: RestoreHistoryResult | null = null;
  try {
    result = await restoreHistoryVersion(
      base.session,
      repo,
      source,
      base.session.who.effective.peek()?.name ?? null,
    );
  } catch (error) {
    reportError('history.restore', error);
  }
  if (result === null) {
    restoreStatus.value = { status: 'failed', error: 'unexpected' };
    return;
  }
  restoreStatus.value = statusOf(result);
  if (!result.ok) return;
  // The project switched while the restore ran: the proposal stays in its own project.
  if (switchHooks !== null && switchHooks.current() !== base) return;
  restoredProposal.value = { id: result.proposalId };
  leaveHistoryView(base);
}

/** Like `restoreFromHistory`, for a side of the History bar that is not a listed row. */
export async function restoreSideFromHistory(
  base: OpenProject,
  repo: GitRepo,
  side: HistorySource,
  rows: readonly HistoryEntry[],
): Promise<void> {
  if (restoreBlockedBy(base) !== null) return;
  restoreStatus.value = { status: 'running' };
  let source: RestoreSource | null = null;
  try {
    source = await restoreSourceOfSide(repo, side, rows);
  } catch (error) {
    reportError('history.restore', error);
  }
  if (source === null) {
    restoreStatus.value = { status: 'failed', error: 'not-found' };
    return;
  }
  // `restoreFromHistory` refuses while it is running: hand it back first.
  restoreStatus.value = IDLE;
  await restoreFromHistory(base, repo, source);
}
