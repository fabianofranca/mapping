import { signal } from '@preact/signals';
import { CommitDialog } from '../history/CommitDialog';
import { useProjectHistory } from '../history/useMergeInProgress';

// The merge commit dialog opened by Conclude merge… (stage #5229, RV9). It cannot live in the review
// bar: concluding removes the merge proposal, which closes the review and unmounts the bar, so the
// editor hosts the dialog and the bar only asks for it.

/** `true` while the merge commit dialog is wanted. */
export const mergeCommitRequested = signal(false);

export function MergeCommitHost() {
  const history = useProjectHistory();
  if (!mergeCommitRequested.value || history === null) return null;
  return (
    <CommitDialog
      history={history}
      onClose={() => {
        mergeCommitRequested.value = false;
      }}
    />
  );
}
