import { useContext } from 'preact/hooks';
import { t } from '../../i18n';
import type { Change, Proposal, ReviewTarget } from '../../model';
import type { FieldChangeIndex } from '../../store/derived';
import { Button, Choice } from '../controls';
import { useEditor } from '../EditorContext';
import { partsText, targetName, valueParts, type ReviewNames } from './changeText';
import { OpenFieldsContext, previousIds } from './FieldChange';
import { IdentityFlags, ReviewHeader } from './ReviewHeader';
import { useMergeReview, useReviewNames } from './useReview';

// The summary at the top of the Details of an item in the review (decision 8 of stage #3206,
// RV5): the header (the proposed name, the old one struck under it, the identity flags), the
// decision card, the preview (Before and After at one scale, RV6) and "What changes (N)". The full read-only
// form goes below it, behind "Show all fields".

interface ReviewSummaryProps {
  readonly kind: 'marking' | 'image';
  readonly id: string;
}

interface SummaryNames {
  readonly newName: string;
  readonly oldName: string;
  readonly renamed: boolean;
}

/** The proposed name and, when the item is renamed, the old one. */
function summaryNames(
  names: ReviewNames,
  target: ReviewTarget,
  rename: Change | null,
): SummaryNames {
  if (!rename) {
    return { newName: targetName(names, target), oldName: '', renamed: false };
  }
  const oldName = partsText(valueParts(names, rename, rename.from, rename.to));
  const newName = partsText(valueParts(names, rename, rename.to, rename.from));
  return { newName, oldName, renamed: oldName !== '' && oldName !== newName };
}

/** A removal stays struck until it is rejected. */
function removalStands(whole: Change | null, proposal: Proposal | null): boolean {
  if (whole?.kind !== 'remove') return false;
  return proposal?.decisions[whole.id]?.state !== 'rejected';
}

/** The header: the proposed name, the old one struck when it changes, and the flags. */
function SummaryHeader({
  target,
  whole,
}: {
  readonly target: ReviewTarget;
  readonly whole: Change | null;
}) {
  const { review } = useEditor();
  const names = useReviewNames();
  const d = review.derived;
  const merge = useMergeReview();
  if (!names) return null;
  // A merge draws no struck old name (stage #5731, decision 16): the Name field below says both.
  const rename = merge
    ? null
    : d.fieldIndex.value.entities.get(target.id ?? '')?.fields.get('name');
  const { newName, oldName, renamed } = summaryNames(names, target, rename ?? null);
  const struck = removalStands(whole, d.proposal.value);
  return (
    <header class="review-summary-header">
      <span class="review-summary-names">
        {struck ? (
          <del class="identity-name">{newName}</del>
        ) : (
          <strong class="identity-name">{newName}</strong>
        )}
        {renamed && (
          <del class="review-summary-old muted" title={t('review.summary.oldName')}>
            {oldName}
          </del>
        )}
      </span>
      <span class="identity-flags">
        <IdentityFlags target={target} whole={whole} />
      </span>
    </header>
  );
}

const TOGGLE = {
  show: 'review.fieldChange.showPrevious',
  hide: 'review.fieldChange.hidePrevious',
} as const;
const MERGE_TOGGLE = {
  show: 'review.merge.showValues',
  hide: 'review.merge.hideValues',
} as const;

/** The changed fields of the item and its annotations: with none, there is no "Only changed" to offer. */
export function changedFieldIds(
  indexes: readonly FieldChangeIndex[],
  id: string,
): string[] {
  return indexes.flatMap((index) => {
    const annotations = (index.annotationsOf.get(id) ?? []).map((c) => c.entityId);
    return previousIds(index, [...new Set([id, ...annotations])]);
  });
}

/**
 * "Only changed" and "Show previous / Hide previous" (stage #5229, RV4, D5): in an item with changed fields, the first
 * hides the unchanged ones (UI state, off by default) and the second opens or closes every previous value at once. In a
 * merge the second reads "Show values / Hide values" (stage #5731, decision 73). The fields that came in directly count
 * as changed.
 */
export function ChangedControls({ id }: { readonly id: string }) {
  const { review, ui } = useEditor();
  const open = useContext(OpenFieldsContext);
  const words = useMergeReview() ? MERGE_TOGGLE : TOGGLE;
  const ids = changedFieldIds(
    [review.derived.fieldIndex.value, review.derived.incomingIndex.value],
    id,
  );
  if (!open || ids.length === 0) return null;
  const allOpen = ids.every((x) => open.value.has(x));
  return (
    <div class="review-changed-controls">
      <Choice
        label={t('review.fieldChange.changedOnly')}
        checked={ui.reviewChangedOnly.value}
        onChange={(e) => (ui.reviewChangedOnly.value = e.currentTarget.checked)}
      />
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          const next = new Set(open.value);
          for (const x of ids) {
            if (allOpen) next.delete(x);
            else next.add(x);
          }
          open.value = next;
        }}
      >
        {t(allOpen ? words.hide : words.show)}
      </Button>
    </div>
  );
}

export function ReviewSummary({ kind, id }: ReviewSummaryProps) {
  const { review } = useEditor();
  const target: ReviewTarget = { level: kind === 'marking' ? 'item' : 'image', id };
  const whole = review.derived.fieldIndex.value.entities.get(id)?.whole ?? null;
  return (
    <div class="review-summary">
      <SummaryHeader target={target} whole={whole} />
      <ReviewHeader target={target} whole={whole} />
      <ChangedControls id={id} />
    </div>
  );
}
