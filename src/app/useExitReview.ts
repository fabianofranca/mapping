import { needsExitReminder } from '../model';
import { useEditor } from '../ui/EditorContext';
import { focusReviewExitTarget } from '../ui/toolWindowLayout';
import type { EditorDialogs } from './useEditorDialogs';

/**
 * Leaving the review: never loses anything; with accepted changes not yet applied, it reminds first
 * (HANDOFF-PROPOSALS 5.3). Used by the review strip.
 */
export function useExitReview(dialogs: EditorDialogs): () => void {
  const { review, ui, open } = useEditor();
  return () => {
    // In the History view "Back to the project" is the only way out (stage #3219, decision 9).
    if (open.history) return;
    // The review cannot be left while its apply runs (stage #3750, decision 9).
    if (review.derived.applying.peek()) return;
    const p = review.derived.proposal.peek();
    if (needsExitReminder(p?.status, review.derived.counts.peek().acceptedPending)) {
      dialogs.show({ kind: 'exitReview' });
    } else {
      const id = review.proposalId.peek();
      if (!review.close()) return;
      ui.reviewReturn.value = id;
      focusReviewExitTarget(id);
    }
  };
}
