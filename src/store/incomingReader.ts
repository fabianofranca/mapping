import { effect, type ReadonlySignal, type Signal } from '@preact/signals';
import type { Change, Project } from '../model';
import { reportError } from '../utils/report';
import type { GitHistory } from './gitHistory';
import { incomingChanges, type MergeIncoming } from './mergeIncoming';

// The one reader of `HEAD` during a merge review (#5295): it compares each committed project with
// the project at `HEAD`, kept in memory with its commit id, so that `HEAD`'s tree is read once per
// `HEAD`.

/** The part of the History state the reader needs. */
export type HeadReader = Pick<GitHistory, 'readHeadId' | 'readHeadProject'> & {
  readonly connection: ReadonlySignal<{ readonly status: string }>;
};

export interface IncomingView {
  /** The conflicts of the open merge review; `null` with no merge review open. */
  readonly conflicts: ReadonlySignal<readonly Change[] | null>;
  /** The merged project (the committed one). */
  readonly merged: ReadonlySignal<Project | null>;
  /** Where the answer goes; it keeps its value while a newer read runs. */
  readonly incoming: Signal<MergeIncoming | null>;
}

interface Head {
  readonly id: string;
  readonly project: Promise<Project | null>;
}

/** The project at `HEAD`, reading its tree only when the commit id changed. */
function headCache(history: HeadReader): () => Promise<Project | null> {
  let cached: Head | null = null;
  return async () => {
    const id = await history.readHeadId();
    if (id === null) return null;
    if (cached?.id !== id) cached = { id, project: history.readHeadProject() };
    const read = cached;
    // A failed read is not kept: the next one tries again.
    const forget = () => {
      if (cached === read) cached = null;
    };
    const project = await read.project.catch((error: unknown) => {
      forget();
      throw error;
    });
    if (project === null) forget();
    return project;
  };
}

/**
 * Keeps `view.incoming` up to date while a merge review is open and the History is connected;
 * clears it otherwise. Returns the function that stops it.
 */
export function watchIncoming(history: HeadReader, view: IncomingView): () => void {
  const readHead = headCache(history);
  // Only the answer to the latest request is written.
  let latest = 0;
  const read = async (
    mine: number,
    merged: Project,
    conflicts: readonly Change[],
  ): Promise<void> => {
    let answer: MergeIncoming | null = null;
    try {
      const head = await readHead();
      if (head !== null) {
        answer = { head, changes: incomingChanges(head, merged, { changes: conflicts }) };
      }
    } catch (error) {
      reportError('history.incoming', error);
    }
    if (mine === latest) view.incoming.value = answer;
  };
  const stop = effect(() => {
    const conflicts = view.conflicts.value;
    const merged = view.merged.value;
    const connected = history.connection.value.status === 'ready';
    const mine = ++latest;
    if (conflicts === null || merged === null || !connected) view.incoming.value = null;
    else void read(mine, merged, conflicts);
  });
  return () => {
    latest++;
    stop();
  };
}
