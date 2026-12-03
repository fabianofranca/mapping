import { t } from '../../i18n';
import type { Change, Proposal, ReviewTarget } from '../../model';
import { useEditor } from '../EditorContext';
import { partsText, targetName, valueParts, type ReviewNames } from './changeText';
import { IdentityFlags, ReviewHeader } from './ReviewHeader';
import { ReviewPreview } from './ReviewPreview';
import { useReviewNames } from './useReview';
import { WhatChanges } from './WhatChanges';

// The summary at the top of the Details of an item in the review (decision 8 of stage #3206,
// RV5): the header (the proposed name, the old one struck under it, the identity flags), the
// decision card, the preview (Before and After at one scale, RV6) and "What changes (N)". The full read-only
// form goes below it, behind "Show all fields".

interface ReviewSummaryProps {
  readonly kind: 'marking' | 'image';
  readonly id: string;
  /** The full form is open below: it takes the focus of a change reached from the list. */
  readonly formOpen: boolean;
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
  if (!names) return null;
  const rename = d.fieldIndex.value.entities.get(target.id ?? '')?.fields.get('name');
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

export function ReviewSummary({ kind, id, formOpen }: ReviewSummaryProps) {
  const { review } = useEditor();
  const target: ReviewTarget = { level: kind === 'marking' ? 'item' : 'image', id };
  const whole = review.derived.fieldIndex.value.entities.get(id)?.whole ?? null;
  return (
    <div class="review-summary">
      <SummaryHeader target={target} whole={whole} />
      <ReviewHeader target={target} whole={whole} />
      <ReviewPreview kind={kind} id={id} />
      <WhatChanges kind={kind} id={id} takesFocus={!formOpen} />
    </div>
  );
}
