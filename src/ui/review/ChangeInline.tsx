import { t } from '../../i18n';
import type { Change } from '../../model';
import type { ReviewNames } from './changeText';
import { DecisionControl, type DecisionValue } from './DecisionControl';
import { DiffValue } from './DiffValue';
import { changeTitle } from './changeText';
import { diffRows } from './ChangePopover';
import { MergeSide } from './MergeSide';
import { isMergeProposal } from './mergeText';
import { mergeDiffRows } from './MergeValue';
import { useEditor } from '../EditorContext';
import { useDecidable, useDecide, useReviewNames } from './useReview';

// What a row that is not a marking expands to (stage #5229, RV2, D2): the previous and the new value
// of each change of the entry, one under the other, right inside the row. The words of the sides come
// from the review's origin (Before/After, Ours/Theirs, Current/Restored). A review that decides keeps
// the decision of each change here, where the popover of the removed "+" button had it.

export function ChangeInline({
  changes,
  readOnly = false,
  names: given,
}: {
  readonly changes: readonly Change[];
  /** The rows of what a merge brings in directly (RV8): nothing to decide there. */
  readonly readOnly?: boolean;
  /** The names to read when they are not the review's own (the incoming rows of a merge). */
  readonly names?: ReviewNames;
}) {
  const reviewNames = useReviewNames();
  const names = given ?? reviewNames;
  const { review } = useEditor();
  const decidable = useDecidable() && !readOnly;
  const decide = useDecide();
  if (!names) return null;
  const open = names.proposal.status === 'open';
  const merge = isMergeProposal(names.proposal);
  const rowsOf = merge ? mergeDiffRows : diffRows;
  return (
    <div class="change-inline" data-change-inline>
      {changes.map((c) => {
        const title = changeTitle(names, c);
        const situation = review.derived.situation.value.get(c.id);
        const decision = names.proposal.decisions[c.id];
        const onDecide = (state: DecisionValue) =>
          decide({ level: 'change', id: c.id }, state);
        const control = {
          value: decision?.state ?? null,
          name: title,
          onDecide,
        };
        return (
          <section key={c.id} class="change-inline-change" aria-label={title}>
            <header class="change-inline-head">
              <strong class="change-inline-title">{title}</strong>
              {decidable &&
                open &&
                (merge ? (
                  // An edited conflict has neither side chosen (decision 25).
                  <MergeSide {...control} edited={decision?.value !== undefined} />
                ) : (
                  <DecisionControl {...control} conflict={situation?.conflict === true} />
                ))}
            </header>
            <DiffValue rows={rowsOf(names, c, situation)} />
          </section>
        );
      })}
      {changes.length === 0 && <p class="muted">{t('review.pop.notThere')}</p>}
    </div>
  );
}
