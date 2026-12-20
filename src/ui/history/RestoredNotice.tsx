import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { Proposal } from '../../model';
import type { GitHistory } from '../../store/gitHistory';
import { RESTORE_PROPOSAL_PREFIX } from '../../store/historyRestore';
import { Button } from '../controls';
import { useEditor } from '../EditorContext';
import { Notice } from '../Notice';
import { reviewOrigin } from '../review/reviewOrigin';
import { CommitDialog } from './CommitDialog';
import { useProjectHistory } from './useMergeInProgress';

// The notice after a restore (stage #5290, E2, decision 20): a restore review that ends `applied` leaves
// the version restored but not committed, and this notice, over the canvas, says so with Commit…, which
// opens the commit dialog (hosted here: the review has closed by then). It lives in memory only and hides
// on dismiss, on a successful commit, when another review opens and when the project closes.

interface RestoredState {
  /** The restore proposal whose review ended. */
  readonly proposalId: string;
  /** Its short hash, as the notice names it. */
  readonly hash: string;
  /** The project's History: the notice belongs to that project only. */
  readonly history: GitHistory;
}

export const restoredNotice = signal<RestoredState | null>(null);

/** The short hash in a restore proposal id (`restore-<7 hex>` or a free variant of it). */
function hashOf(id: string): string {
  return id.slice(RESTORE_PROPOSAL_PREFIX.length).split('-')[0] ?? '';
}

/** A restore review ended: an `applied` one raises the notice; one that rejected everything does not. */
export function noteRestoreEnded(p: Proposal, history: GitHistory | null): void {
  if (history === null || p.status !== 'applied' || reviewOrigin(p) !== 'restore') return;
  restoredNotice.value = { proposalId: p.id, hash: hashOf(p.id), history };
}

export function RestoredNotice() {
  const { open, review } = useEditor();
  const history = useProjectHistory();
  const [committing, setCommitting] = useState(false);
  const state = restoredNotice.value;
  const reviewing = review.proposalId.value;
  // Another review opening ends the notice for good; the ended restore's own review does not.
  const other = state !== null && reviewing !== null && reviewing !== state.proposalId;
  useEffect(() => {
    if (other) restoredNotice.value = null;
  }, [other]);
  // The project closing: the editor unmounts (a History view's editor leaves the notice alone).
  useEffect(
    () => () => {
      if (open.history === undefined) restoredNotice.value = null;
    },
    [open],
  );
  if (open.history !== undefined || state === null || state.history !== history)
    return null;
  const show = reviewing === null;
  return (
    <>
      {show && (
        <div class="canvas-corner canvas-corner-start" data-canvas-obstacle="children">
          <div data-restored-notice={state.proposalId}>
            <Notice
              tone="info"
              size="sm"
              icon="history"
              onDismiss={() => {
                restoredNotice.value = null;
              }}
              actions={
                <Button
                  size="sm"
                  variant="primary"
                  data-restored-commit
                  onClick={() => setCommitting(true)}
                >
                  {t('history.restoredNotice.commit')}
                </Button>
              }
            >
              {t('history.restoredNotice.text', { hash: state.hash })}
            </Notice>
          </div>
        </div>
      )}
      {committing && (
        <CommitDialog
          history={state.history}
          onClose={() => setCommitting(false)}
          onCommitted={() => {
            restoredNotice.value = null;
          }}
        />
      )}
    </>
  );
}
