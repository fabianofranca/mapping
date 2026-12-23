import { computed } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { watchIncoming } from '../../store/incomingReader';
import { useEditor } from '../EditorContext';
import { isMergeProposal } from '../review/mergeText';
import { useProjectHistory } from './useMergeInProgress';

// The one reader of what a merge brings in with no conflict (stage #5229, RV8, #5295). It has no
// visible UI: while a merge review is open and the History is connected it writes
// `review.incoming`, whatever the Changes filter shows.

export function IncomingReader(): null {
  const { review, store } = useEditor();
  const history = useProjectHistory();
  useEffect(() => {
    if (history === null) return undefined;
    const conflicts = computed(() => {
      const proposal = review.derived.proposal.value;
      return proposal && isMergeProposal(proposal) ? proposal.changes : null;
    });
    return watchIncoming(history, {
      conflicts,
      merged: store.committed,
      incoming: review.incoming,
    });
  }, [history, review, store]);
  return null;
}
