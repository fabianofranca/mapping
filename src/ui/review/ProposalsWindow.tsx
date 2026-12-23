import { t } from '../../i18n';
import { showToast } from '../../store/ui';
import { useEditor } from '../EditorContext';
import { IconButton } from '../controls';
import { REVIEW_KEYS } from './DecisionControl';
import { ProposalList } from './ProposalList';
import { ReviewLevels } from './ReviewLevels';
import { useDecidable } from './useReview';
import { isChangesReview } from './useReviewCommands';

// Content of the Proposals window (bottom): the list of
// proposals outside review (and during a merge or a restore, which never appear here) and the
// levels of the open proposal in the other reviews.

export interface ProposalsWindowProps {
  /** Opens Help at the proposals section. */
  readonly onHelp: () => void;
}

/** Checks the folder now (proposals new, changed or deleted outside). */
export function useScanProposals(): () => void {
  const { session, ui } = useEditor();
  return () => {
    session.proposals.scan({ full: true }).then(
      (found) => {
        if (found.unavailable) {
          showToast(ui, t('proposals.scanUnavailable'));
          return;
        }
        const changes = found.added.length + found.changed.length + found.removed.length;
        showToast(
          ui,
          changes === 0
            ? t('proposals.scanNothing')
            : t('proposals.scanFound', { count: changes }),
        );
      },
      () => showToast(ui, t('proposals.scanFailed')),
    );
  };
}

/**
 * Header actions: outside review and during a merge or a restore, "Check the folder now"; in the
 * other reviews, "Next pending" (N).
 */
export function ProposalsHeaderActions() {
  const { review, canvas } = useEditor();
  const scan = useScanProposals();
  const decidable = useDecidable();
  const inChanges = isChangesReview(review.derived.proposal.value);
  if (review.proposalId.value !== null && !inChanges) {
    // A history session has nothing pending to step to.
    if (!decidable) return null;
    return (
      <IconButton
        icon="arrowDown"
        label={t('review.nextPending')}
        shortcut={REVIEW_KEYS.nextPending}
        disabled={review.derived.pendingIds.value.length === 0}
        onClick={() => {
          if (review.step('pending', 1)) canvas.current?.centerSelection();
        }}
      />
    );
  }
  return <IconButton icon="refresh" label={t('proposals.scan')} onClick={scan} />;
}

export function ProposalsWindow({ onHelp }: ProposalsWindowProps) {
  const { review } = useEditor();
  const scan = useScanProposals();
  const inChanges = isChangesReview(review.derived.proposal.value);
  const id = review.proposalId.value;
  if (id !== null && !inChanges) return <ReviewLevels key={id} />;
  return <ProposalList onHelp={onHelp} onScan={scan} />;
}
