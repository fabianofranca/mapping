import { useEffect, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import { needsExitReminder } from '../../model';
import { Button } from '../controls';
import { Dialog } from '../Dialog';
import { reviewExitTarget } from '../toolWindowLayout';
import { useEditor } from '../EditorContext';
import { DecisionMark } from './DecisionMark';
import { mergeCountParts, mergeCounts } from './mergeText';
import { useApplyAccepted, useMergeReview } from './useReview';
import type { Proposal } from '../../model';

// Reminder when leaving the review (HANDOFF-PROPOSALS 5.3): with accepted changes not yet applied,
// leaving asks (the rule is `needsExitReminder`, from the model; what decides to show it is
// `app/useExitReview.ts`). Nothing is lost in any case: the decisions and notes stay in the
// proposal. Actions: Apply now · N (main), Leave anyway and Keep reviewing.

const AGENT_TEXTS = {
  text: 'review.exitDialog.text',
  applying: 'review.applying',
  blocked: 'review.applyBlocked',
} as const;

const MERGE_TEXTS = {
  text: 'review.merge.exitDialog.text',
  applying: 'review.merge.applying',
  blocked: 'review.merge.applyBlocked',
} as const;

/** The sides of a merge: only the counts that exist, with the neutral mark. */
function MergeSummary({ proposal }: { readonly proposal: Proposal }) {
  const ids = proposal.changes.map((c) => c.id);
  return (
    <ul class="exit-review-summary">
      {mergeCountParts(mergeCounts(proposal, ids)).map(({ side, text }) => (
        <li key={side}>
          <DecisionMark
            state={side === 'none' ? 'undecided' : 'accepted'}
            tone="merge"
            decorative
          />
          {text}
        </li>
      ))}
    </ul>
  );
}

function DecisionSummary() {
  const counts = useEditor().review.derived.counts.value;
  return (
    <ul class="exit-review-summary">
      <li>
        <DecisionMark state="accepted" decorative />
        {t('review.exitDialog.accepted', { count: counts.acceptedPending })}
      </li>
      <li>
        <DecisionMark state="rejected" decorative />
        {t('review.exitDialog.rejected', { count: counts.rejected })}
      </li>
      <li>
        <DecisionMark state="undecided" decorative />
        {t('review.exitDialog.undecided', { count: counts.undecided })}
      </li>
    </ul>
  );
}

export function ExitReviewDialog({ onClose }: { readonly onClose: () => void }) {
  const { review, ui } = useEditor();
  const apply = useApplyAccepted();
  const counts = review.derived.counts.value;
  const canApply = review.derived.canApply.value;
  // Its own "Apply now" (or another apply) is on its way: nothing leaves the review until it ends.
  const applying = review.derived.applying.value;
  const merge = useMergeReview();
  const texts = merge ? MERGE_TEXTS : AGENT_TEXTS;
  const proposal = review.derived.proposal.value;
  // The proposal from when the dialog opened: leaving resets `proposalId` before focus returns.
  const proposalId = useRef(review.proposalId.peek());
  // Both the effect below and the end of "Apply now" can leave: only the first does.
  const left = useRef(false);
  const exit = () => {
    if (left.current || !review.close()) return;
    left.current = true;
    onClose();
    ui.reviewReturn.value = proposalId.current;
  };
  // The click on "Leave" decided from the state before an application in progress finished:
  // if, once open, the reminder stopped applying (nothing awaits anymore), it leaves without asking.
  const reminder = needsExitReminder(
    review.derived.proposal.value?.status,
    counts.acceptedPending,
  );
  // It waits for the apply to end: `review.close()` refuses while it runs.
  useEffect(() => {
    if (!reminder && !applying) exit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reminder, applying]);
  return (
    <Dialog
      title={t('review.exitDialog.title')}
      onCancel={onClose}
      // "Keep reviewing" returns to the strip button; leaving goes to the proposal button.
      returnFocus={() => reviewExitTarget(proposalId.current)}
      actions={
        <div class="exit-review-actions">
          <Button onClick={onClose}>{t('review.exitDialog.continue')}</Button>
          <Button
            disabled={applying}
            title={applying ? t(texts.applying) : undefined}
            onClick={exit}
          >
            {t('review.exitDialog.exit')}
          </Button>
          <Button
            variant="primary"
            disabled={!canApply}
            onClick={() =>
              void apply().then((ok) => {
                if (ok) exit();
                // An unsaved edit held it: close the dialog so the person sees the edit and the message.
                else if (review.drafts.peek().size > 0) onClose();
              })
            }
          >
            {t('review.exitDialog.apply', { count: counts.acceptedPending })}
          </Button>
        </div>
      }
    >
      <p>{t(texts.text, { count: counts.acceptedPending })}</p>
      {merge && proposal ? <MergeSummary proposal={proposal} /> : <DecisionSummary />}
      <p class="muted">{t('review.exitDialog.nothingLost')}</p>
      {applying ? (
        <p class="muted">{t(texts.applying)}</p>
      ) : (
        !canApply && <p class="muted">{t(texts.blocked)}</p>
      )}
    </Dialog>
  );
}
