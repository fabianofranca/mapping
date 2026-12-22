import { t } from '../../i18n';
import type { LevelSummary } from '../../model';

// Progress of a review. A proposal has two parts (accepted and rejected); a merge has one, the share
// of conflicts with a side chosen (stage #5731).

type Summary = Pick<LevelSummary, 'accepted' | 'rejected' | 'undecided' | 'total'>;

const share = (part: number, total: number) => `${(part / Math.max(1, total)) * 100}%`;

export function ProgressBar({
  summary,
  wide,
  merge,
}: {
  readonly summary: Summary;
  readonly wide?: boolean;
  readonly merge?: boolean;
}) {
  const chosen = summary.total - summary.undecided;
  const label = merge
    ? t('review.merge.progressLabel', { chosen, total: summary.total })
    : t('proposals.progressLabel', {
        accepted: summary.accepted,
        rejected: summary.rejected,
        undecided: summary.undecided,
      });
  return (
    <span
      class={wide ? 'review-progress review-progress-wide' : 'review-progress'}
      role="img"
      aria-label={label}
    >
      {merge ? (
        <i
          class="review-progress-chosen"
          style={{ width: share(chosen, summary.total) }}
        />
      ) : (
        <>
          <i
            class="review-progress-yes"
            style={{ width: share(summary.accepted, summary.total) }}
          />
          <i
            class="review-progress-no"
            style={{ width: share(summary.rejected, summary.total) }}
          />
        </>
      )}
    </span>
  );
}
