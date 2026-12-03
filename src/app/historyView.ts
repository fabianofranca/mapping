import { effect, signal } from '@preact/signals';
import { packageDirOf, type Project } from '../model';
import { canInflate } from '../storage/git/inflate';
import type { GitRepo } from '../storage/git/repo';
import type { SnapshotFiles } from '../storage/git/snapshotStorage';
import { gitRepoFolders } from '../storage/gitRepoFolders';
import type { ProjectStorage } from '../storage/types';
import { createGitHistory, type GitHistory } from '../store/gitHistory';
import {
  openHistorySession,
  type HistorySource,
  type HistoryTarget,
} from '../store/historySession';
import { err, guarded, ok, type AppResult } from './appResult';
import { displayImagesOf } from './displayImagesOf';
import { reportError } from '../utils/report';
import type { OpenProject } from './controller';

// The History view (stage #3219, GH3, decision 9): a read-only session over a commit or a pair,
// next to the open project, whose session stays alive and keeps saving.

/**
 * The History view, as the project `App` renders instead of the open one; `null` when there is
 * none. Its `history` field says what it shows.
 */
export const historyView = signal<OpenProject | null>(null);

const histories = new WeakMap<OpenProject, GitHistory>();
const stoppers = new WeakMap<OpenProject, () => void>();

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
    });
    histories.set(open, history);
    stoppers.set(open, syncView(open, history));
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

/** Identifies what a target shows: the same key means the open view is still the right one. */
function targetKey(target: HistoryTarget, repo: GitRepo): string {
  const side = (source: HistorySource | 'empty'): string =>
    source === 'empty' ? 'empty' : `${source.id}/${source.tree ?? ''}/${source.at}`;
  const repoId = repoIds.get(repo) ?? repoIds.set(repo, ++repoCount).get(repo);
  return target.kind === 'snapshot'
    ? `${repoId}|s|${side(target.source)}`
    : `${repoId}|c|${side(target.before)}|${side(target.after)}`;
}

const repoIds = new WeakMap<GitRepo, number>();
let repoCount = 0;

/** Closing the project drops its History state. */
export function forgetProjectHistory(open: OpenProject): void {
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
    const next: OpenProject = {
      kind: 'folder',
      session: opened.session,
      display: displayImagesOf(opened.session),
      localId: null,
      unexported: signal(false),
      history: { target, proposalId: opened.proposalId, storage: opened.storage },
    };
    // A newer selection (or "Back to the project") came in while this one opened: it wins.
    if (mine !== opens) {
      await release(next);
      return ok({});
    }
    const previous = historyView.peek();
    historyView.value = next;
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
  await release(view);
}
