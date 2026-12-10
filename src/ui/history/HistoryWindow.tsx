import { useEffect, useRef, useState } from 'preact/hooks';
import { openProject } from '../../app/controller';
import {
  historyView,
  restoreBlockedBy,
  restoreFromHistory,
  restoreSourceOfEntry,
  restoreStatus,
} from '../../app/historyView';
import { t } from '../../i18n';
import type { GitHistory, HistorySelection } from '../../store/gitHistory';
import type { HistoryEntry } from '../../storage/git/history';
import { Button } from '../controls';
import { CommitRow, UncommittedRow, type RowRestore } from './CommitRow';
import { ConnectRepository } from './ConnectRepository';
import { RestoreStatusLine } from './HistoryBar';
import { HistoryBranchBar } from './HistoryBranchBar';
import { CommitDialog } from './CommitDialog';
import { MergeInProgressNotice } from './MergeInProgressNotice';
import { uncommittedSummary } from './commitSummary';
import { focusLost } from './focusLost';

// The History window (stage #3219, GH4, decisions 4, 10, 11 and 14): the commits that changed the
// project folder, Uncommitted changes on top, "Load more", the shallow notice and the connection
// notices. It reads a `GitHistory` and selects in it; what the selection opens is the controller's
// (`src/app/historyView.ts`). It publishes `data-history-commits` (the commits listed, without the
// Uncommitted changes row) for the tests and the tester.

const WORKING = 'working';
const RETURN_DEBOUNCE_MS = 250;

/** Is the row part of the selection (a commit, or the commit of "Changes in this commit")? */
function isSelected(selection: HistorySelection, key: string): boolean {
  if (selection.kind === 'rows') return selection.keys.includes(key);
  return selection.kind === 'changes' && selection.key === key;
}

/**
 * The row menu's restore, for the open project (not a History view's own read-only session): `null`
 * for a row with nothing to restore. A restore while no History view is open says how it went in
 * this window, since the History bar is not there.
 */
function rowRestoreOf(
  history: GitHistory,
): (entry: HistoryEntry) => RowRestore | undefined {
  const base = openProject.value;
  const repo = history.repo();
  const blockedBy = base ? restoreBlockedBy(base) : 'read-only';
  return (entry) => {
    const source = restoreSourceOfEntry(entry);
    if (!base || !repo || !source) return undefined;
    return { blockedBy, onRestore: () => void restoreFromHistory(base, repo, source) };
  };
}

function HistoryRows({ history }: { readonly history: GitHistory }) {
  const restoreOf = rowRestoreOf(history);
  const rows = history.rows.value;
  const summaries = history.summaries.value;
  const selection = history.selection.value;
  const uncommitted = history.uncommitted.value;
  const [committing, setCommitting] = useState(false);
  return (
    <>
      {committing && (
        <CommitDialog history={history} onClose={() => setCommitting(false)} />
      )}
      <MergeInProgressNotice history={history} onCommit={() => setCommitting(true)} />
      <ul
        class="history-list"
        role="list"
        aria-label={t('history.listLabel')}
        data-history-list
      >
        {uncommitted.status === 'changes' && (
          <UncommittedRow
            rowKey={WORKING}
            summary={uncommittedSummary(uncommitted)}
            selected={isSelected(selection, WORKING)}
            disabled={uncommitted.total === 0}
            onSelect={(additive) => history.select(WORKING, additive)}
            {...(history.canWrite.value ? { onCommit: () => setCommitting(true) } : {})}
          />
        )}
        {rows.map((entry) => (
          <CommitRow
            key={entry.hash}
            entry={entry}
            rowKey={entry.hash}
            summary={summaries.get(entry.hash)}
            selected={isSelected(selection, entry.hash)}
            onSelect={(additive) => history.select(entry.hash, additive)}
            onChanges={() => history.selectChanges(entry.hash)}
            restore={restoreOf(entry)}
          />
        ))}
      </ul>
      {rows.length === 0 && history.done.value && (
        <p class="history-note muted">{t('history.empty')}</p>
      )}
      {!history.done.value && (
        <Button class="history-more" onClick={() => void history.loadMore()}>
          {t('history.loadMore')}
        </Button>
      )}
      {history.shallow.value && <p class="history-note muted">{t('history.shallow')}</p>}
    </>
  );
}

export function HistoryWindow({ history }: { readonly history: GitHistory }) {
  const state = history.connection.value;
  // The window opens: `idle` looks for the repository (the project folder, then the connected
  // folder; it never opens a picker by itself) and `ready` checks it against the disk. While it is
  // mounted, the browser window coming back also checks it (stage #3742, decision 4).
  useEffect(() => {
    const status = history.connection.peek().status;
    if (status === 'idle') void history.connect();
    else if (status === 'ready') void history.refresh();
    // Coming back to the window fires `focus` and `visibilitychange` together: one refresh.
    let last = 0;
    const onReturn = (): void => {
      const now = Date.now();
      if (now - last < RETURN_DEBOUNCE_MS) return;
      last = now;
      if (history.connection.peek().status === 'ready') void history.refresh();
    };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') onReturn();
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [history]);
  const ready = state.status === 'ready';
  const root = useRef<HTMLDivElement>(null);
  const wasReady = useRef(ready);
  // The rows return after the error notice (Try again, or Refresh that failed): whoever had the
  // focus on the notice lost it, so it goes to the first row (the window itself with no rows).
  useEffect(() => {
    const returned = ready && !wasReady.current;
    wasReady.current = ready;
    if (!returned || !focusLost()) return;
    const first = root.current?.querySelector<HTMLElement>('button[data-history-key]');
    (first ?? root.current)?.focus();
  }, [ready]);
  return (
    <div
      ref={root}
      tabIndex={-1}
      class="history-window"
      data-history-commits={ready ? history.rows.value.length : 0}
    >
      {ready && historyView.value === null && restoreStatus.value.status !== 'idle' && (
        <p class="history-note">
          <RestoreStatusLine status={restoreStatus.value} attr />
        </p>
      )}
      {ready && <HistoryBranchBar history={history} />}
      {ready ? (
        <HistoryRows history={history} />
      ) : (
        <ConnectRepository history={history} />
      )}
    </div>
  );
}
