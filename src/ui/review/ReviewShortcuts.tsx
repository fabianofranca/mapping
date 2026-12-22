import { t } from '../../i18n';
import { BREAKPOINTS } from '../../theme/breakpoints';
import { useEditor } from '../EditorContext';
import { useMediaQuery } from '../useMediaQuery';
import { MERGE_KEYS, REVIEW_KEYS } from './DecisionControl';
import { useDecidable, useReviewOrigin } from './useReview';

// The shortcut foot of a review: under the Proposals list in an agent proposal (and in a restore
// or a History comparison), under the Changes list in a merge (stage #5731, decisions 13 and 55).

type Entry = readonly [key: string, label: string];

/** The six keys of a merge, with its own words. */
function mergeEntries(): readonly Entry[] {
  return [
    [MERGE_KEYS.ours, t('review.merge.side.ours')],
    [MERGE_KEYS.theirs, t('review.merge.side.theirs')],
    [REVIEW_KEYS.nextPending, t('review.merge.keys.nextPending')],
    [REVIEW_KEYS.nextConflict, t('review.nextConflict')],
    [REVIEW_KEYS.toggleView, t('review.merge.keys.toggleView')],
    [REVIEW_KEYS.apply, t('review.concludeShort')],
  ];
}

function acceptEntries(canConclude: boolean): readonly Entry[] {
  return [
    [REVIEW_KEYS.accept, t('review.accept')],
    [REVIEW_KEYS.reject, t('review.reject')],
    [REVIEW_KEYS.nextPending, t('review.nextPending')],
    [REVIEW_KEYS.nextConflict, t('review.nextConflict')],
    [REVIEW_KEYS.toggleView, t('review.view.toggle')],
    [REVIEW_KEYS.apply, t(canConclude ? 'review.concludeShort' : 'review.applyShort')],
  ];
}

/** A history session decides and applies nothing: only the navigation keys are offered. */
function readOnlyEntries(): readonly Entry[] {
  return [
    [REVIEW_KEYS.nextConflict, t('review.nextConflict')],
    [REVIEW_KEYS.toggleView, t('review.view.toggle')],
  ];
}

/**
 * Footer with the main shortcuts (desktop). Under Proposals, in a narrow window (same threshold
 * as `ReviewBar`) it shows only the first three, on one line; the others still work by keyboard
 * and in Help › Shortcuts. A merge always lists its six, wrapping as needed.
 */
export function ReviewShortcuts() {
  const { review } = useEditor();
  const decidable = useDecidable();
  const merge = useReviewOrigin() === 'merge';
  const narrow = useMediaQuery(`(max-width: ${BREAKPOINTS.compact}px)`);
  const all = merge
    ? mergeEntries()
    : decidable
      ? acceptEntries(review.derived.canConclude.value)
      : readOnlyEntries();
  const compact = narrow && !merge;
  const items = compact ? all.slice(0, 3) : all;
  return (
    <div
      class={compact ? 'review-footer review-footer-compact' : 'review-footer'}
      role="group"
      aria-label={t('review.shortcuts')}
    >
      {items.map(([key, label]) => (
        <span key={key}>
          <kbd class="kbd">{key}</kbd>
          {label}
        </span>
      ))}
    </div>
  );
}
