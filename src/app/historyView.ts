import { signal } from '@preact/signals';
import { canInflate } from '../storage/git/inflate';
import type { GitRepo } from '../storage/git/repo';
import type { SnapshotFiles } from '../storage/git/snapshotStorage';
import { gitRepoFolders } from '../storage/gitRepoFolders';
import type { ProjectStorage } from '../storage/types';
import { createGitHistory, type GitHistory } from '../store/gitHistory';
import { openHistorySession, type HistoryTarget } from '../store/historySession';
import { err, guarded, ok, type AppResult } from './appResult';
import { displayImagesOf } from './displayImagesOf';
import type { OpenProject } from './controller';

// The History view (stage #3219, GH3, decision 9): a read-only session over a commit or a pair,
// next to the open project, whose session stays alive and keeps saving.

/**
 * The History view, as the project `App` renders instead of the open one; `null` when there is
 * none. Its `history` field says what it shows.
 */
export const historyView = signal<OpenProject | null>(null);

const histories = new WeakMap<OpenProject, GitHistory>();

/** The files of the open project's folder as a snapshot reads them (Uncommitted changes, decision 11). */
function workingFilesOf(storage: ProjectStorage): SnapshotFiles {
  return {
    readFile: (path) =>
      path.startsWith('images/')
        ? storage.readImage(path)
        : path.startsWith('specs/')
          ? storage.readSpecFile(path)
          : Promise.resolve(null),
    listFiles: async (dir) =>
      dir === 'images'
        ? [...(await storage.listImages())].sort()
        : dir === 'specs' || dir.startsWith('specs/')
          ? [...(await storage.listSpecDir(dir))].sort()
          : [],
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
      workingFiles: workingFilesOf(session.storage),
    });
    histories.set(open, history);
  }
  return history;
}

/** Closing the project drops its History state. */
export function forgetProjectHistory(open: OpenProject): void {
  histories.get(open)?.dispose();
  histories.delete(open);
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
    const opened = await openHistorySession(
      { repo, ...(base.handle === undefined ? {} : { folderName: base.handle.name }) },
      target,
    );
    if (!opened.ok) return ok({ unreadable: opened.reason });
    await closeHistoryView();
    historyView.value = {
      kind: 'folder',
      session: opened.session,
      display: displayImagesOf(opened.session),
      localId: null,
      unexported: signal(false),
      history: { target, proposalId: opened.proposalId, storage: opened.storage },
    };
    return ok({});
  });
}

/** "Back to the project": the History view goes away and the open project is shown again. */
export async function closeHistoryView(): Promise<void> {
  const view = historyView.peek();
  if (!view) return;
  historyView.value = null;
  view.display.dispose();
  await view.session.close();
}
