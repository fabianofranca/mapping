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
