import { t } from '../../i18n';
import { entryCount } from '../../model/reviewEntries';
import type { HistoryTarget } from '../../store/historySession';
import { useEditor } from '../EditorContext';
import { isCommitTarget } from '../history/changesRows';
import { useProjectHistory } from '../history/useMergeInProgress';
import type { HeaderVariant } from './ReviewHeader';
import { reviewOrigin, type ReviewOrigin } from './reviewOrigin';
import { useReviewOrigin } from './useReview';

// The title of the review header (stage #5229, RV1, D1, D18 and D19): what the review is called by where
// it came from. Only an agent proposal says "Proposal"; History says "Commit <hash> · N changes", a merge
// "Merge of <theirs> → <ours>" and a restore "Restore version <hash>". Below the proposal level, the
// variant's own label ("Marking changed", "Image created"…) is the same for every origin.

const SHORT = 7;
const HISTORY_ID = /^history-([^-]+)-([^-]+)$/;
const RESTORE_ID = /^restore-([0-9a-f]+)/;

function historyCommitText(b: string, count: number): string {
  const key =
    count === 1 ? 'review.header.origin.historyOne' : 'review.header.origin.history';
  return t(key, { hash: b, count });
}

function historyPairText(a: string, b: string, count: number): string {
  const key =
    count === 1
      ? 'review.header.origin.historyPairOne'
      : 'review.header.origin.historyPair';
  return t(key, { a, b, count });
}

function historyWorkingText(count: number): string {
  const key =
    count === 1
      ? 'review.header.origin.historyWorkingOne'
      : 'review.header.origin.historyWorking';
  return t(key, { count });
}

function historyText(id: string, count: number, target: HistoryTarget | null): string {
  const match = HISTORY_ID.exec(id);
  const a = match?.[1] ?? '';
  const b = match?.[2] ?? id;
  if (b === 'working') return historyWorkingText(count);
  if (target === null || isCommitTarget(target)) return historyCommitText(b, count);
  return historyPairText(a, b, count);
}

function mergeLabel(merge: { branchLabel: string; subject: string; mergeHead: string }) {
  const plain = merge.branchLabel === '' || merge.branchLabel === merge.subject;
  return plain ? merge.mergeHead.slice(0, SHORT) : merge.branchLabel;
}

/** The merge's two names (D19): theirs from `MERGE_MSG` (else `MERGE_HEAD`), ours from the current branch (else `HEAD`). */
export function useMergeNames(): {
  readonly theirs: string;
  readonly ours: string;
} | null {
  const history = useProjectHistory();
  const merge = history?.mergeInProgress.value ?? null;
  const branch = history?.branch.value ?? null;
  if (merge === null || branch === null) return null;
  return {
    theirs: mergeLabel(merge),
    ours: branch.name ?? (branch.hash ?? '').slice(0, SHORT),
  };
}

function MergeKind() {
  const names = useMergeNames();
  return (
    <>{names === null ? t('review.merge.tag') : t('review.header.origin.merge', names)}</>
  );
}

function OriginKind({
  origin,
  count,
}: {
  readonly origin: ReviewOrigin;
  readonly count: number;
}) {
  const { review, open } = useEditor();
  const proposal = review.derived.proposal.value;
  const id = proposal?.id ?? '';
  if (origin === 'history') {
    // The header counts entries like the Changes window (D21): an item and its annotations are one.
    const entries = proposal === null ? count : entryCount(proposal);
    return <>{historyText(id, entries, open.history?.target ?? null)}</>;
  }
  if (origin === 'restore') {
    return (
      <>{t('review.header.origin.restore', { hash: RESTORE_ID.exec(id)?.[1] ?? id })}</>
    );
  }
  return <MergeKind />;
}

/** The header's kind text: the variant's label, or the origin's own title at the proposal level. */
export function HeaderKind({
  variant,
  count,
}: {
  readonly variant: HeaderVariant;
  /** The changes under the level (entries from RV2). */
  readonly count: number;
}) {
  const origin = useReviewOrigin();
  if (variant !== 'proposal' || origin === 'agent') {
    return <>{t(`review.header.kind.${variant}`)}</>;
  }
  return <OriginKind origin={origin} count={count} />;
}

/**
 * The title of a review where the app shows it by name (the bar and the Details identity): a merge reads
 * "Merge of <theirs> → <ours>" while the merge is known (D19), every other review its stored title.
 */
export function useReviewTitle(
  p: { readonly id: string; readonly title: string; readonly merge?: unknown } | null,
): string {
  const names = useMergeNames();
  if (p === null) return '';
  if (reviewOrigin(p) !== 'merge' || names === null) return p.title;
  return t('review.header.origin.merge', names);
}
