import { t } from '../../i18n';
import type { HistoryTarget } from '../../store/historySession';
import { useEditor } from '../EditorContext';
import { isCommitTarget } from '../history/changesRows';
import { useProjectHistory } from '../history/useMergeInProgress';
import type { HeaderVariant } from './ReviewHeader';
import { useReviewOrigin } from './useReview';

// The title of the review header (stage #5229, RV1, D1, D18 and D19): what the review is called by where
// it came from. Only an agent proposal says "Proposal"; History says "Commit <hash> · N changes", a merge
// "Merge of <theirs> → <ours>" and a restore "Restore version <hash>". Below the proposal level, the
// variant's own label ("Marking changed", "Image created"…) is the same for every origin.

const SHORT = 7;
const HISTORY_ID = /^history-([^-]+)-([^-]+)$/;
const RESTORE_ID = /^restore-([0-9a-f]+)/;

function historyText(id: string, count: number, target: HistoryTarget | null): string {
  const match = HISTORY_ID.exec(id);
  const a = match?.[1] ?? '';
  const b = match?.[2] ?? id;
  const one = count === 1;
  if (b === 'working') {
    return t(
      one
        ? 'review.header.origin.historyWorkingOne'
        : 'review.header.origin.historyWorking',
      { count },
    );
  }
  if (target === null || isCommitTarget(target)) {
    return t(one ? 'review.header.origin.historyOne' : 'review.header.origin.history', {
      hash: b,
      count,
    });
  }
  return t(
    one ? 'review.header.origin.historyPairOne' : 'review.header.origin.historyPair',
    {
      a,
      b,
      count,
    },
  );
}

/** The merge's two names (D19): theirs from `MERGE_MSG` (else `MERGE_HEAD`), ours from the current branch (else `HEAD`). */
function useMergeNames(): { readonly theirs: string; readonly ours: string } | null {
  const history = useProjectHistory();
  const merge = history?.mergeInProgress.value ?? null;
  const branch = history?.branch.value ?? null;
  if (merge === null || branch === null) return null;
  const theirs =
    merge.branchLabel === '' || merge.branchLabel === merge.subject
      ? merge.mergeHead.slice(0, SHORT)
      : merge.branchLabel;
  const ours = branch.name ?? (branch.hash ?? '').slice(0, SHORT);
  return { theirs, ours };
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
  const { review, open } = useEditor();
  const mergeNames = useMergeNames();
  if (variant !== 'proposal' || origin === 'agent') {
    return <>{t(`review.header.kind.${variant}`)}</>;
  }
  const id = review.derived.proposal.value?.id ?? '';
  if (origin === 'history') {
    return <>{historyText(id, count, open.history?.target ?? null)}</>;
  }
  if (origin === 'restore') {
    const hash = RESTORE_ID.exec(id)?.[1] ?? id;
    return <>{t('review.header.origin.restore', { hash })}</>;
  }
  return mergeNames === null ? (
    <>{t('review.merge.tag')}</>
  ) : (
    <>{t('review.header.origin.merge', mergeNames)}</>
  );
}
