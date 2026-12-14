import { t } from '../../i18n';
import { isToolWindowOpen } from '../../store/toolWindows';
import { Button } from '../controls';
import { useEditor } from '../EditorContext';
import { useMergeInProgress } from '../history/useMergeInProgress';
import { Notice } from '../Notice';
import { isMergeProposal } from './mergeText';
import { useReviewCommands } from './useReviewCommands';

// The notice of a merge waiting for review (stage #5229, RV6, D37): "Merge with N conflicts to review"
// and Review, over the canvas, while an open merge proposal exists and the review is not on it. The
// History window says the same with its own merge notice (Review merge): while it shows that one, this
// one stays out. It publishes `data-merge-review-notice` on its root and `data-merge-review-open` on the button.

/** The open merge proposal waiting in the project's proposals, with its conflicts (newest first). */
function useWaitingMerge(): { readonly id: string; readonly conflicts: number } | null {
  const { review, open } = useEditor();
  const reviewing = review.proposalId.value;
  const row = review.derived.rows.value.find(
    (r) => isMergeProposal(r.proposal) && r.proposal.status === 'open',
  );
  // A History view is read only; a review already on the merge needs no nudge.
  if (open.history !== undefined || !row || row.proposal.id === reviewing) return null;
  return { id: row.proposal.id, conflicts: row.conflicts };
}

export function MergeReviewNotice() {
  const { openReview } = useReviewCommands();
  const merge = useWaitingMerge();
  // The History window's own merge notice is showing: it already offers Review merge.
  const historyNotice = useMergeInProgress() !== null && isToolWindowOpen('history');
  if (!merge || historyNotice) return null;
  return (
    <div class="canvas-corner canvas-corner-start" data-canvas-obstacle="children">
      <div data-merge-review-notice={merge.id}>
        <Notice
          tone="info"
          size="sm"
          icon="merge"
          actions={
            <Button
              size="sm"
              variant="primary"
              data-merge-review-open
              onClick={() => openReview(merge.id)}
            >
              {t('review.mergeNotice.review')}
            </Button>
          }
        >
          {merge.conflicts === 1
            ? t('review.mergeNotice.textOne')
            : t('review.mergeNotice.text', { count: merge.conflicts })}
        </Notice>
      </div>
    </div>
  );
}
