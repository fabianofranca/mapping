import { useEffect } from 'preact/hooks';
import { restoredProposal, type RestoredHandOff } from '../../app/historyView';
import { t } from '../../i18n';
import type { GitHistory } from '../../store/gitHistory';
import { INCOMING_REVIEW_ID, incomingReviewProposal } from '../../store/mergeIncoming';
import { useEditor, type EditorContextValue } from '../EditorContext';
import { openReviewIn } from '../review/useReviewCommands';
import { useProjectHistory } from './useMergeInProgress';

// Opens the review on the proposal a "Restore this version" just wrote (stage #3229, GR3,
// decision 9). It has no visible UI: the History view hands the proposal over through the one-shot
// `restoredProposal` signal and closes; the open project's editor, shown again, consumes it here and
// opens the review at Both, the review's own starting view. The same hand-off opens the in-memory
// review of a merge with no conflict (stage #5229, RV8, D31): there is no proposal to find, so it is built here,
// and only once the committed project is the merged one (#5294): a hand-off with a `revision` waits
// for it, and is dropped when the merge ends or the project's editor unmounts.

function openHandOff(
  editor: EditorContextValue,
  history: GitHistory | null,
  proposalId: string,
): void {
  const merged = proposalId === INCOMING_REVIEW_ID ? editor.store.committed.peek() : null;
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
}

/** Whether the hand-off has to wait, and if so whether its merge ended or its project arrived. */
function handOffState(
  pending: RestoredHandOff,
  editor: EditorContextValue,
  history: GitHistory | null,
): 'ready' | 'waiting' | 'ended' {
  if (pending.revision === undefined) return 'ready';
  if (!history?.mergeInProgress.value) return 'ended';
  const committed = editor.store.committed.value?.revision ?? -1;
  return committed >= pending.revision ? 'ready' : 'waiting';
}

/** A waiting hand-off does not outlive the project's own editor. */
function useDropOnUnmount(own: boolean): void {
  useEffect(() => {
    if (!own) return undefined;
    return () => {
      if (restoredProposal.peek()?.revision !== undefined) restoredProposal.value = null;
    };
  }, [own]);
}

export function RestoredReview({ hidden = false }: { readonly hidden?: boolean }): null {
  const editor = useEditor();
  const history = useProjectHistory();
  // Only the open project's own editor, once shown: not a History view's, nor one behind it.
  const own = !editor.open.history;
  const pending = own && !hidden ? restoredProposal.value : null;
  const state = pending && handOffState(pending, editor, history);
  useDropOnUnmount(own);
  useEffect(() => {
    if (pending === null || state === 'waiting') return;
    // One-shot: taken before opening, so a re-render never opens it twice.
    restoredProposal.value = null;
    if (state === 'ready') openHandOff(editor, history, pending.id);
  }, [editor, history, pending, state]);
  return null;
}
