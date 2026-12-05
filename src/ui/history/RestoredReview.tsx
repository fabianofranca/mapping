import { useEffect } from 'preact/hooks';
import { restoredProposal } from '../../app/historyView';
import { useEditor } from '../EditorContext';
import { openReviewIn } from '../review/useReviewCommands';

// Opens the review on the proposal a "Restore this version" just wrote (stage #3229, GR3,
// decision 9). It has no visible UI: the History view hands the proposal over through the one-shot
// `restoredProposal` signal and closes; the open project's editor, shown again, consumes it here and
// opens the review at Both, the review's own starting view.

export function RestoredReview({ hidden = false }: { readonly hidden?: boolean }): null {
  const editor = useEditor();
  // Only the open project's own editor, once shown: not a History view's, nor one behind it.
  const active = !editor.open.history && !hidden;
  const proposalId = active ? restoredProposal.value : null;
  useEffect(() => {
    if (proposalId === null) return;
    // One-shot: taken before opening, so a re-render never opens it twice.
    restoredProposal.value = null;
    openReviewIn(editor, proposalId);
  }, [editor, proposalId]);
  return null;
}
