import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { GitHistory } from '../../store/gitHistory';
import { isToolWindowOpen } from '../../store/toolWindows';
import { Button } from '../controls';
import { Dialog } from '../Dialog';
import { useEditor } from '../EditorContext';
import { useProjectHistory } from '../history/useMergeInProgress';
import { Notice } from '../Notice';
import { isMergeProposal } from './mergeText';
import { useReviewCommands } from './useReviewCommands';

// The notice of a merge waiting for review (stage #5229, RV6, D37): "Merge with N conflicts to review"
// and Review, over the canvas, while an open merge proposal exists and the review is not on it. The
// History window says the same with its own merge notice (Review merge): while it shows that one, this
// one stays out. With no merge in progress (the History `ready` with none, or no History) it says so and
// offers Review and Discard, which asks first and removes the proposal's folder (stage #5290, C1,
// decision 17). While the History is not `ready`, or a merge is in progress, the text is the usual one.
// It publishes `data-merge-review-notice` on its root and `data-merge-review-open` on the button.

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

/** The Discard button and its confirmation (an alert dialog); Cancel keeps the folder. */
function DiscardMerge({ id }: { readonly id: string }) {
  const { review } = useEditor();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const close = () => {
    if (busy) return;
    setFailed(false);
    setAsking(false);
  };
  const confirm = async () => {
    setBusy(true);
    const result = await review.discardOpenProposal(id);
    setBusy(false);
    if (result.ok) setAsking(false);
    else setFailed(true);
  };
  return (
    <>
      <Button size="sm" data-merge-review-discard onClick={() => setAsking(true)}>
        {t('review.mergeNotice.discard')}
      </Button>
      {asking && (
        <Dialog
          title={t('review.mergeNotice.discardTitle')}
          alert
          onCancel={close}
          actions={
            <>
              <Button autofocus disabled={busy} onClick={close}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                data-merge-review-discard-confirm
                onClick={() => void confirm()}
              >
                {t('review.mergeNotice.discardConfirm')}
              </Button>
            </>
          }
        >
          <p>{t('review.mergeNotice.discardBody')}</p>
          {failed && (
            <p class="field-error" role="alert">
              {t('review.mergeNotice.discardFailed')}
            </p>
          )}
        </Dialog>
      )}
    </>
  );
}

/** The notice's sentence: the merge is over, or how many conflicts wait. */
function noticeText(ended: boolean, conflicts: number): string {
  if (ended) return t('review.mergeNotice.ended');
  return conflicts === 1
    ? t('review.mergeNotice.textOne')
    : t('review.mergeNotice.text', { count: conflicts });
}

/** No merge in progress: the History is `ready` with none, or the project has no History. */
function mergeEnded(history: GitHistory | null): boolean {
  if (history === null) return true;
  return (
    history.mergeInProgress.value === null && history.connection.value.status === 'ready'
  );
}

export function MergeReviewNotice() {
  const { openReview } = useReviewCommands();
  const merge = useWaitingMerge();
  const history = useProjectHistory();
  const inProgress = (history?.mergeInProgress.value ?? null) !== null;
  // The History window's own merge notice is showing: it already offers Review merge.
  const historyNotice = inProgress && isToolWindowOpen('history');
  if (!merge || historyNotice) return null;
  const ended = mergeEnded(history);
  return (
    <div class="canvas-corner canvas-corner-start" data-canvas-obstacle="children">
      <div data-merge-review-notice={merge.id}>
        <Notice
          tone="info"
          size="sm"
          icon="merge"
          actions={
            <>
              <Button
                size="sm"
                variant="primary"
                data-merge-review-open
                onClick={() => openReview(merge.id)}
              >
                {t('review.mergeNotice.review')}
              </Button>
              {ended && <DiscardMerge id={merge.id} />}
            </>
          }
        >
          {noticeText(ended, merge.conflicts)}
        </Notice>
      </div>
    </div>
  );
}
