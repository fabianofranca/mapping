import { t } from '../../i18n';
import type { ChangeCounts } from '../../store/gitHistory';

// The summary text of a History row (stage #3219, GH4, decision 4): the counts by change type of
// `computeChanges(parent, commit)`, in the order created, changed, moved, replaced, removed. Pure.

const ORDER = [
  ['created', 'history.summary.created'],
  ['changed', 'history.summary.changed'],
  ['moved', 'history.summary.moved'],
  ['replaced', 'history.summary.replaced'],
  ['removed', 'history.summary.removed'],
] as const;

/** "2 created, 1 changed, 1 removed", or "No changes" when every count is zero. */
export function commitSummary(counts: ChangeCounts): string {
  const parts = ORDER.filter(([type]) => counts[type] > 0).map(([type, key]) =>
    t(key, { count: counts[type] }),
  );
  return parts.length > 0 ? parts.join(', ') : t('history.summary.none');
}

/** "1 file" or "N files": what Uncommitted changes says when only files changed (decision 18). */
export function filesSummary(files: number): string {
  return files === 1
    ? t('history.summary.filesOne')
    : t('history.summary.files', { count: files });
}

/** The text of the Uncommitted changes row: the usual counts, or the file count when only files changed. */
export function uncommittedSummary(state: {
  readonly counts: ChangeCounts;
  readonly total: number;
  readonly files: number;
}): string {
  return state.total === 0 ? filesSummary(state.files) : commitSummary(state.counts);
}
