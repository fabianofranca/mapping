import { useContext } from 'preact/hooks';
import { t } from '../../i18n';
import { bulkDecidable, type JsonValue, type ReviewTarget } from '../../model';
import type { DecisionResult } from '../../store/proposalActions';
import { showToast } from '../../store/ui';
import { EditorContext, useEditor } from '../EditorContext';
import type { ReviewNames } from './changeText';
import type { DecisionValue } from './DecisionControl';
import { isMergeProposal } from './mergeText';
import { reviewOrigin, type ReviewOrigin } from './reviewOrigin';
import { askReplacementApply } from './replacementUi';
import { isChangesReview, useReviewCommands } from './useReviewCommands';
import { openToolWindow } from '../toolWindowLayout';

// Hooks shared by the review components: the names (current project + "how it would look"),
// deciding with the error notice, and navigating (selecting and showing on the canvas).

/** Current project, "how it would look" and the open proposal; `null` outside the review. */
export function useReviewNames(): ReviewNames | null {
  const { store, review } = useEditor();
  const proposal = review.derived.proposal.value;
  const current = store.committed.value;
  if (!proposal || !current) return null;
  return { current, preview: review.derived.preview.value?.project ?? null, proposal };
}

/** The origin of the review under way (D16): agent, merge, History or restore. */
export function useReviewOrigin(): ReviewOrigin {
  return reviewOrigin(useContext(EditorContext)?.review.derived.proposal.value);
}

/** Is the proposal under review a git merge? Components ask `reviewKey` for the words, never `merge`. */
export function useMergeReview(): boolean {
  return isMergeProposal(useContext(EditorContext)?.review.derived.proposal.value);
}

/**
 * Can this review decide? `false` in a history session (a read-only synthetic proposal): no
 * decision control, note or apply action is drawn then. Outside an editor context (isolated
 * component) it is `true`, as in a normal review.
 */
export function useDecidable(): boolean {
  return useContext(EditorContext)?.review.decidable.value ?? true;
}

/**
 * Decides a target and notifies if the decision was refused (e.g. the proposal is no longer open).
 * In a merge, a level above a change goes through `useDecideSides`, which keeps edited values.
 */
export function useDecide(): (target: ReviewTarget, state: DecisionValue) => void {
  const { review } = useEditor();
  const { report } = useReviewCommands();
  const decideSides = useDecideSides();
  return (target, state) => {
    const tree = review.derived.tree.peek();
    if (
      target.level !== 'change' &&
      tree &&
      isMergeProposal(review.derived.proposal.peek())
    ) {
      decideSides(tree.changeIdsOf(target), state);
      return;
    }
    void review.decide(target, state).then((result: DecisionResult) => {
      if (!result.ok) report(result.error);
    });
  };
}

/** Writes the merge review's edited value of a change; an error is reported. */
export function useDecideEdited(): (changeId: string, value: JsonValue) => void {
  const { review } = useEditor();
  const { report } = useReviewCommands();
  return (changeId, value) => {
    void review.decideEdited(changeId, value).then((result) => {
      if (result && !result.ok) report(result.error);
    });
  };
}

/**
 * The one path of the side buttons (stage #5731, decision 63): decides several changes in a single
 * decision (one "Undo"), skips the edited merge conflicts and says how many it kept. A side picked on
 * the field itself does not come here: it replaces the edit. An error is reported once.
 */
export function useDecideSides(): (ids: readonly string[], state: DecisionValue) => void {
  const { review, ui } = useEditor();
  const { report } = useReviewCommands();
  return (ids, state) => {
    const proposal = review.derived.proposal.peek();
    if (!proposal) return;
    const decidable = bulkDecidable(proposal, ids);
    const kept = ids.length - decidable.length;
    if (kept > 0) {
      const key = kept === 1 ? 'review.merge.keptOne' : 'review.merge.keptMany';
      showToast(ui, t(key, { count: kept }));
    }
    if (decidable.length === 0) return;
    const targets = decidable.map((id): ReviewTarget => ({ level: 'change', id }));
    void review.decideMany(targets, state).then((result) => {
      if (result && !result.ok) report(result.error);
    });
  };
}

/**
 * Selects a review level and shows it on the canvas (the canvas selection follows the
 * review's through `useReviewSync`). `center` centers the view.
 */
export function useReviewNavigate(): (target: ReviewTarget, center?: boolean) => void {
  const { review, canvas } = useEditor();
  return (target, center = true) => {
    review.select(target);
    if (center) canvas.current?.centerSelection();
  };
}

const UNDO_KEYS = {
  accepted: 'review.undo.accepted',
  rejected: 'review.undo.rejected',
  cleared: 'review.undo.cleared',
} as const;

const MERGE_UNDO_KEYS = {
  accepted: 'review.merge.undo.theirs',
  rejected: 'review.merge.undo.ours',
  cleared: 'review.merge.undo.cleared',
} as const;

/** Message of the batch that was just decided (the notice with "Undo"). */
export function undoMessage(
  changed: number,
  cascaded: number,
  state: DecisionValue,
  merge = false,
): string {
  const keys = merge ? MERGE_UNDO_KEYS : UNDO_KEYS;
  const main = t(keys[state ?? 'cleared'], { count: changed });
  return cascaded > 0
    ? `${main} ${t('review.undo.cascaded', { count: cascaded })}`
    : main;
}

/** Leads to the problem that blocks "Apply": selects the first change involved. */
export function useShowProblem(): () => void {
  const { review, canvas } = useEditor();
  return () => {
    const invalid = review.derived.invalid.peek().changeIds;
    const first = review.derived.proposal.peek()?.changes.find((c) => invalid.has(c.id));
    if (!first) return;
    review.select({ level: 'change', id: first.id });
    const inChanges = isChangesReview(review.derived.proposal.peek());
    openToolWindow(inChanges ? 'changes' : 'proposals');
    openToolWindow('details');
    canvas.current?.centerSelection();
  };
}

/** "Accept all" / "Reject all" (the visible ones, with active filters). */
export function useDecideVisible(): (state: 'accepted' | 'rejected') => void {
  const { review } = useEditor();
  const { report } = useReviewCommands();
  return (state) => {
    void review.decideVisible(state).then((result) => {
      if (result && !result.ok) report(result.error);
    });
  };
}

/**
 * An unsaved edit holds the conclusion (stage #5731, decision 82): goes to the first conflict that has one, opens it
 * and says so. `true` when it held.
 */
function useHoldForDraft(): () => boolean {
  const { review, ui, canvas } = useEditor();
  return () => {
    const drafts = review.drafts.peek();
    const conflicts = review.derived.conflictIds.peek();
    const order = review.derived.order.peek();
    const [first] = [...drafts.keys()]
      .filter((id) => conflicts.has(id))
      .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    if (first === undefined) return false;
    review.select({ level: 'change', id: first });
    openToolWindow('changes');
    openToolWindow('details');
    review.requestMark(first);
    canvas.current?.centerSelection();
    showToast(ui, t('review.merge.edit.unsaved'));
    return true;
  };
}

/** "Apply accepted": one undo entry; when blocked, leads to the problem. */
export function useApplyAccepted(): () => Promise<boolean> {
  const { review, ui } = useEditor();
  const { report } = useReviewCommands();
  const showProblem = useShowProblem();
  const holdForDraft = useHoldForDraft();
  return async () => {
    if (holdForDraft()) return false;
    if (!review.derived.canApply.peek()) {
      if (review.derived.validation.peek()?.ok === false) {
        report('blocked');
        showProblem();
      }
      return false;
    }
    // A pair decided separately that leaves a new marking inside a kept one: ask first (never blocks).
    if (review.derived.replacementWarnings.peek().length > 0) {
      if (!(await askReplacementApply(review))) return false;
    }
    const result = await review.apply();
    if (!result) return false;
    if (!result.ok) {
      report(result.error, result.path);
      if (result.error === 'blocked') showProblem();
      return false;
    }
    showToast(ui, t('review.applied', { count: result.applied }));
    return true;
  };
}

/** "Review concluded: proposal rejected." (or "…applied."), the toast of both Conclude review entry points. */
export function concludedText(status: 'applied' | 'rejected', merge = false): string {
  if (status === 'applied') return t('review.concluded.applied');
  return t(merge ? 'review.merge.concludedOurs' : 'review.concluded.rejected');
}

/**
 * "Conclude review" of the open proposal (the bar button and its shortcut): closes it as `rejected`
 * or `applied`, keeping the review open, view only. The refusals (an agent revision left something
 * new to decide, `incomplete`) go to the toast.
 */
export function useConcludeReview(): () => Promise<boolean> {
  const { review, ui } = useEditor();
  const { report } = useReviewCommands();
  const holdForDraft = useHoldForDraft();
  return async () => {
    if (holdForDraft() || !review.derived.canConclude.peek()) return false;
    const result = await review.conclude();
    if (!result) return false;
    if (!result.ok) {
      report(result.error);
      return false;
    }
    showToast(
      ui,
      concludedText(result.status, isMergeProposal(review.derived.proposal.peek())),
    );
    return true;
  };
}
