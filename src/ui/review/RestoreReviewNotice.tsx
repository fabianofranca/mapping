import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import { RESTORE_PROPOSAL_PREFIX } from '../../store/historyRestore';
import { Button } from '../controls';
import { Dialog } from '../Dialog';
import { useEditor } from '../EditorContext';
import { Notice } from '../Notice';
import { reviewOrigin } from './reviewOrigin';
import { useReviewCommands } from './useReviewCommands';

// The notice of a restore waiting for review (stage #5290, E2, decision 21): "Restore of <hash> waiting
// for review", over the canvas, in the corner of the merge notice, with Review and Discard. Discard asks
// first and removes the proposal's folder (decision 17). It is the way back to a restore left open.

/** The newest open restore proposal not under review; never in a History view (read only). */
function useWaitingRestore(): { readonly id: string; readonly hash: string } | null {
  const { review, open } = useEditor();
  if (open.history !== undefined) return null;
  const reviewing = review.proposalId.value;
  const row = review.derived.rows.value.find(
    (r) => reviewOrigin(r.proposal) === 'restore' && r.proposal.status === 'open',
  );
  if (!row || row.proposal.id === reviewing) return null;
  const id = row.proposal.id;
  return { id, hash: id.slice(RESTORE_PROPOSAL_PREFIX.length).split('-')[0] ?? '' };
}

/** The Discard button and its confirmation (an alert dialog); Cancel keeps the folder. */
function DiscardRestore({ id }: { readonly id: string }) {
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
      <Button size="sm" data-restore-review-discard onClick={() => setAsking(true)}>
        {t('history.restoreWaiting.discard')}
      </Button>
      {asking && (
        <Dialog
          title={t('history.restoreWaiting.discardTitle')}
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
                data-restore-review-discard-confirm
                onClick={() => void confirm()}
              >
                {t('history.restoreWaiting.discardConfirm')}
              </Button>
            </>
          }
        >
          <p>{t('history.restoreWaiting.discardBody')}</p>
          {failed && (
            <p class="field-error" role="alert">
              {t('history.restoreWaiting.discardFailed')}
            </p>
          )}
        </Dialog>
      )}
    </>
  );
}

export function RestoreReviewNotice() {
  const { openReview } = useReviewCommands();
  const restore = useWaitingRestore();
  if (!restore) return null;
  return (
    <div class="canvas-corner canvas-corner-start" data-canvas-obstacle="children">
      <div data-restore-review-notice={restore.id}>
        <Notice
          tone="info"
          size="sm"
          icon="history"
          actions={
            <>
              <Button
                size="sm"
                variant="primary"
                data-restore-review-open
                onClick={() => openReview(restore.id)}
              >
                {t('history.restoreWaiting.review')}
              </Button>
              <DiscardRestore id={restore.id} />
            </>
          }
        >
          {t('history.restoreWaiting.text', { hash: restore.hash })}
        </Notice>
      </div>
    </div>
  );
}
