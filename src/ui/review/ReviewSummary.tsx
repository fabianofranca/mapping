import { t } from '../../i18n';
import type { Change, ReviewTarget } from '../../model';
import { useEditor } from '../EditorContext';
import { partsText, targetName, valueParts } from './changeText';
import { IdentityFlags, ReviewHeader } from './ReviewHeader';
import { useReviewNames } from './useReview';
import { WhatChanges } from './WhatChanges';

// The summary at the top of the Details of an item in the review (decision 8 of stage #3206,
// RV5): the header (the proposed name, the old one struck under it, the identity flags), the
// decision card, the place of the preview (filled by RV6) and "What changes (N)". The full read-only
// form goes below it, behind "Show all fields".

interface ReviewSummaryProps {
  readonly kind: 'marking' | 'image';
  readonly id: string;
  /** The full form is open below: it takes the focus of a change reached from the list. */
  readonly formOpen: boolean;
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
  const entity = d.fieldIndex.value.entities.get(target.id ?? '');
  const rename = entity?.fields.get('name') ?? null;
  const oldName = rename
    ? partsText(valueParts(names, rename, rename.from, rename.to))
    : '';
  const newName = rename
    ? partsText(valueParts(names, rename, rename.to, rename.from))
    : targetName(names, target);
  // A removal stays struck until it is rejected.
  const struck =
    whole?.kind === 'remove' &&
    d.proposal.value?.decisions[whole.id]?.state !== 'rejected';
  return (
    <header class="review-summary-header">
      <span class="review-summary-names">
        {struck ? (
          <del class="identity-name">{newName}</del>
        ) : (
          <strong class="identity-name">{newName}</strong>
        )}
        {rename && oldName !== '' && oldName !== newName && (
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
      {/* The preview (before and after, one scale) goes here (RV6). */}
      <WhatChanges kind={kind} id={id} takesFocus={!formOpen} />
    </div>
  );
}
