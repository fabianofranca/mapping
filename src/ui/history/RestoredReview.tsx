import { useEffect } from 'preact/hooks';
import { restoredProposal } from '../../app/historyView';
import { t } from '../../i18n';
import { INCOMING_REVIEW_ID, incomingReviewProposal } from '../../store/mergeIncoming';
import { useEditor } from '../EditorContext';
import { openReviewIn } from '../review/useReviewCommands';
import { useProjectHistory } from './useMergeInProgress';

// Opens the review on the proposal a "Restore this version" just wrote (stage #3229, GR3,
// decision 9). It has no visible UI: the History view hands the proposal over through the one-shot
// `restoredProposal` signal and closes; the open project's editor, shown again, consumes it here and
// opens the review at Both, the review's own starting view. The same hand-off opens the in-memory
// review of a merge with no conflict (stage #5229, RV8, D31): there is no proposal to find, so it is built here.

export function RestoredReview({ hidden = false }: { readonly hidden?: boolean }): null {
  const editor = useEditor();
  const history = useProjectHistory();
  // Only the open project's own editor, once shown: not a History view's, nor one behind it.
  const active = !editor.open.history && !hidden;
  const proposalId = active ? restoredProposal.value : null;
  useEffect(() => {
    if (proposalId === null) return;
    // One-shot: taken before opening, so a re-render never opens it twice.
    restoredProposal.value = null;
    const merged =
      proposalId === INCOMING_REVIEW_ID ? editor.store.committed.peek() : null;
    if (merged !== null) {
      const branch = history?.mergeInProgress.peek()?.branchLabel ?? '';
      const proposal = incomingReviewProposal(merged, {
        title: t('review.merge.incomingTitle', { branch }),
        createdAt: new Date().toISOString(),
      });
      openReviewIn(editor, proposalId, undefined, proposal);
      return;
    }
    // The in-memory review has no proposal to find: without the project there is nothing to open.
    if (proposalId !== INCOMING_REVIEW_ID) openReviewIn(editor, proposalId);
  }, [editor, history, proposalId]);
  return null;
}
