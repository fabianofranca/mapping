import { signal } from '@preact/signals';
import type { GitHistory } from '../../store/gitHistory';
import { CommitDialog } from '../history/CommitDialog';
import { useProjectHistory } from '../history/useMergeInProgress';

// The merge commit dialog opened by Conclude merge… (stage #5229, RV9). It cannot live in the review
// bar: concluding removes the merge proposal, which closes the review and unmounts the bar, so the
// editor hosts the dialog and the bar only asks for it.

/** The History whose merge commit dialog is wanted (one project's, never another open project's); `null` with none. */
export const mergeCommitRequested = signal<GitHistory | null>(null);

export function MergeCommitHost() {
  const history = useProjectHistory();
  if (history === null || mergeCommitRequested.value !== history) return null;
  return (
    <CommitDialog
      history={history}
      onClose={() => {
        mergeCommitRequested.value = null;
      }}
    />
  );
}
