import { useEffect } from 'preact/hooks';
import { t } from '../../i18n';
import type { GitHistory, HistorySelection } from '../../store/gitHistory';
import { Button } from '../controls';
import { CommitRow, UncommittedRow } from './CommitRow';
import { ConnectRepository } from './ConnectRepository';
import { commitSummary } from './commitSummary';

// The History window (stage #3219, GH4, decisions 4, 10, 11 and 14): the commits that changed the
// project folder, Uncommitted changes on top, "Load more", the shallow notice and the connection
// notices. It reads a `GitHistory` and selects in it; what the selection opens is the controller's
// (`src/app/historyView.ts`). It publishes `data-history-commits` (the commits listed, without the
// Uncommitted changes row) for the tests and the tester.

const WORKING = 'working';

/** Is the row part of the selection (a commit, or the commit of "Changes in this commit")? */
function isSelected(selection: HistorySelection, key: string): boolean {
  if (selection.kind === 'rows') return selection.keys.includes(key);
  return selection.kind === 'changes' && selection.key === key;
}

function HistoryRows({ history }: { readonly history: GitHistory }) {
  const rows = history.rows.value;
  const summaries = history.summaries.value;
  const selection = history.selection.value;
  const uncommitted = history.uncommitted.value;
  return (
    <>
      <ul
        class="history-list"
        role="list"
        aria-label={t('history.listLabel')}
        data-history-list
      >
        {uncommitted.status === 'changes' && (
          <UncommittedRow
            rowKey={WORKING}
            summary={commitSummary(uncommitted.counts)}
            selected={isSelected(selection, WORKING)}
            onSelect={(additive) => history.select(WORKING, additive)}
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
  // The first time the window opens: looks for the repository (the project folder, then the
  // connected folder). It never opens a picker by itself.
  useEffect(() => {
    if (history.connection.peek().status === 'idle') void history.connect();
  }, [history]);
  const ready = state.status === 'ready';
  return (
    <div
      class="history-window"
      data-history-commits={ready ? history.rows.value.length : 0}
    >
      {ready ? (
        <HistoryRows history={history} />
      ) : (
        <ConnectRepository history={history} />
      )}
    </div>
  );
}
