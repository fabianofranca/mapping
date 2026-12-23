import { t } from '../../i18n';
import type { Proposal } from '../../model';
import { showConversation } from '../../store/threadUi';
import { setEditing, showToast } from '../../store/ui';
import type { ProposalActionError } from '../../store/proposalActions';
import { useEditor, type EditorContextValue } from '../EditorContext';
import { proposalErrorMessage } from '../labels';
import { openToolWindow } from '../toolWindowLayout';
import { proposalKey } from './mergeText';
import { reviewOrigin } from './reviewOrigin';

/**
 * A merge and a restore are read in the Changes window, with the bottom panel closed, and never in
 * Proposals (stage #5731, decisions 4 and 41).
 */
export function isChangesReview(proposal: Parameters<typeof reviewOrigin>[0]): boolean {
  const origin = reviewOrigin(proposal);
  return origin === 'merge' || origin === 'restore';
}

/** How long a review error warning stays in view. */
export const REVIEW_ERROR_MS = 6000;

export interface ReviewCommands {
  /** Opens the proposal in the review: Details, Proposals for an agent proposal, its conversation. */
  openReview(proposalId: string): boolean;
  /** Shows the message of a refused action. */
  report(error: ProposalActionError, path?: string): void;
}

type Reporter = (error: ProposalActionError, path?: string) => void;

function reporterOf(editor: EditorContextValue): Reporter {
  return (error, path) =>
    showToast(editor.ui, proposalErrorMessage(error, path), REVIEW_ERROR_MS);
}

/** Warns by toast why the proposal did not open. */
function reportOpenError(
  editor: EditorContextValue,
  error: 'unknown-proposal' | 'withdrawn' | 'no-project' | 'applying',
): void {
  const { ui } = editor;
  if (error === 'withdrawn') showToast(ui, t('proposals.withdrawnInfo'), REVIEW_ERROR_MS);
  else if (error === 'applying')
    showToast(
      ui,
      t(proposalKey(editor.review.derived.proposal.peek(), 'applying')),
      REVIEW_ERROR_MS,
    );
  else
    reporterOf(editor)(error === 'unknown-proposal' ? 'unknown-proposal' : 'no-project');
}

/**
 * Opens the proposal in the review (Details; Proposals for an agent proposal) and warns by toast when it
 * cannot; `inMemory` opens that proposal from memory, with nothing read or written in `proposals/`. Not a hook: it serves the click of a citation chip, which has the editor context at hand.
 */
export function openReviewIn(
  editor: EditorContextValue,
  proposalId: string,
  threadId?: string,
  inMemory?: Proposal,
): boolean {
  const { review, ui, canvas, derived } = editor;
  // `inMemory`: the review of a merge with no conflict (RV8, D31), a proposal that is never stored.
  const result = inMemory ? review.openInMemory(inMemory) : review.open(proposalId);
  if (!result.ok) {
    reportOpenError(editor, result.error);
    return false;
  }
  ui.reviewReturn.value = null;
  // Edit is unavailable during a review (stage #3181, decision 15): it opens in View.
  setEditing(ui, false);
  openToolWindow('details');
  // A merge or a restore never appears in Proposals: it is read in Changes and Details (decision 35).
  if (reviewOrigin(review.derived.proposal.peek()) === 'agent') {
    openToolWindow('proposals');
  }
  // The conversation of the proposal (the card's own, or the first one that linked it) stays in
  // view in the Conversation window; with none, the window is left as it is.
  const linked = threadId ?? derived.threads.proposalThreads.peek().get(proposalId);
  if (linked !== undefined) showConversation(ui, linked);
  // Back to the last item seen: shows it on the canvas after the next draw.
  const center = () => canvas.current?.centerSelection();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(center);
  if (result.resumed === 'full' && result.newConflicts === 0) {
    showToast(ui, t('review.resumed'));
  }
  if (result.newConflicts > 0) {
    showToast(
      ui,
      t('review.newConflicts', { count: result.newConflicts }),
      REVIEW_ERROR_MS,
    );
  }
  return true;
}

/** Review commands used by the list, by the new-proposal notice and by the status bar. */
export function useReviewCommands(): ReviewCommands {
  const editor = useEditor();
  return {
    report: reporterOf(editor),
    openReview: (proposalId) => openReviewIn(editor, proposalId),
  };
}
