import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { ariaKeys } from '../../app/shortcuts';
import { t } from '../../i18n';
import { effectiveFilters, hasActiveFilters, type Proposal } from '../../model';
import type { GitHistory, MergeInProgressState } from '../../store/gitHistory';
import { INCOMING_REVIEW_ID } from '../../store/mergeIncoming';
import { BREAKPOINTS } from '../../theme/breakpoints';
import { Button } from '../controls';
import { useEditor } from '../EditorContext';
import { noteRestoreEnded } from '../history/RestoredNotice';
import { useProjectHistory } from '../history/useMergeInProgress';
import { useMergeEnd } from './mergeEnd';
import { Icon } from '../icons';
import { MenuPopover } from '../MenuPopover';
import { mergeCommitRequested } from './MergeCommitHost';
import { MergeApplyButton, MergeDiscard, MergeTerminalHelp } from './MergeApplyButton';
import { useMediaQuery } from '../useMediaQuery';
import { REVIEW_KEYS } from './DecisionControl';
import { DecisionMark } from './DecisionMark';
import { useReviewTitle } from './HeaderKind';
import { Flag } from './Flag';
import { reviewOrigin } from './reviewOrigin';
import { proposalKey } from './mergeText';
import { ProgressBar } from './ProgressBar';
import { ReplacementApplyDialog } from './ReplacementApplyDialog';
import { reviewBarRef } from './reviewBarRef';
import {
  useApplyAccepted,
  useConcludeReview,
  useDecidable,
  useDecideSides,
  useDecideVisible,
  useShowProblem,
  useMergeReview,
} from './useReview';

// Review mode strip (HANDOFF-PROPOSALS 5.2, ReviewBar): REVIEW badge, title,
// source, progress, counts and the four actions (Reject all changes, Accept all changes, Apply
// accepted · N, the only primary, and Exit review). With active filters, the bulk action only
// applies to what the list shows. Below 1200px it is compact (counts with only an icon and the
// bulk action in a "Bulk" menu).

function Stat({
  label,
  value,
  compact,
  warn,
  children,
}: {
  readonly label: string;
  readonly value: number;
  readonly compact: boolean;
  readonly warn?: boolean;
  readonly children: ComponentChildren;
}) {
  return (
    <span class={warn ? 'review-stat review-stat-warn' : 'review-stat'} title={label}>
      {children}
      <b>{value}</b>
      <span class={compact ? 'visually-hidden' : 'review-stat-label'}>{label}</span>
    </span>
  );
}

/** The counts of a merge review: conflicts without a side, ours, theirs and edited (an edit is an accepted decision with its own value). */
function MergeStats({ narrow }: { readonly narrow: boolean }) {
  const { review } = useEditor();
  const c = review.derived.counts.value;
  const none = Math.max(0, c.conflicts - c.ours - c.theirs - c.edited);
  return (
    <>
      <Stat
        label={t('review.merge.count.none')}
        value={none}
        compact={narrow}
        warn={none > 0}
      >
        <DecisionMark state="undecided" tone="merge" decorative />
      </Stat>
      <Stat label={t('review.merge.count.ours')} value={c.ours} compact={narrow}>
        <Icon name="merge" />
      </Stat>
      <Stat label={t('review.merge.count.theirs')} value={c.theirs} compact={narrow}>
        <Icon name="merge" />
      </Stat>
      <Stat label={t('review.merge.count.edited')} value={c.edited} compact={narrow}>
        <Icon name="note" />
      </Stat>
    </>
  );
}

/**
 * "All ours" / "All theirs": decide every change of the whole merge, in one decision, what goes with a conflict
 * included (the annotations of a removed marking).
 */
function MergeBulk({
  open,
  compact,
}: {
  readonly open: boolean;
  readonly compact: boolean;
}) {
  const { review } = useEditor();
  const decideSides = useDecideSides();
  const decideAll = (state: 'accepted' | 'rejected'): void => {
    const changes = review.derived.proposal.peek()?.changes ?? [];
    decideSides(
      changes.map((c) => c.id),
      state,
    );
  };
  const disabled = !open || review.derived.conflictIds.value.size === 0;
  const button = (side: 'ours' | 'theirs', role?: 'menuitem') => {
    const ours = side === 'ours';
    return (
      <Button
        role={role}
        data-merge-all={side}
        title={t(ours ? 'review.merge.allOursTip' : 'review.merge.allTheirsTip')}
        disabled={disabled}
        onClick={() => decideAll(ours ? 'rejected' : 'accepted')}
      >
        {t(ours ? 'review.merge.allOurs' : 'review.merge.allTheirs')}
      </Button>
    );
  };
  // As in an ordinary review, a compact window keeps the two in a menu (the pt-BR bar does not fit otherwise).
  return compact ? (
    <MenuPopover label={t('review.bulk')} buttonLabel={t('review.bulkName')}>
      {button('ours', 'menuitem')}
      {button('theirs', 'menuitem')}
    </MenuPopover>
  ) : (
    <>
      {button('ours')}
      {button('theirs')}
    </>
  );
}

/** Why "Apply accepted" is disabled, in the order of precedence; `null` when nothing blocks it. */
function applyBlockedReason(
  readOnly: boolean,
  applying: boolean,
  acceptedPending: number,
  invalid: boolean,
  merge: boolean,
): string | null {
  if (readOnly) return t('proposal.error.readOnly');
  if (applying) return t(merge ? 'review.merge.applying' : 'review.applying');
  if (acceptedPending === 0)
    return t(merge ? 'review.merge.applyNone' : 'review.applyNone');
  if (invalid) return t(merge ? 'review.merge.applyBlocked' : 'review.applyBlocked');
  return null;
}

/** Label of "Apply accepted · N" (or "Conclude review") and the reason it is disabled. */
const APPLY_WORDS = {
  agent: { count: 'review.applyCount', tip: 'review.applyTip' },
  merge: { count: 'review.merge.applyCount', tip: 'review.merge.applyTip' },
} as const;

const applyWords = (merge: boolean) => APPLY_WORDS[merge ? 'merge' : 'agent'];

export function useApplyState() {
  const { review, store } = useEditor();
  const d = review.derived;
  const end = useMergeEnd(d.proposal.value);
  const merge = useMergeReview();
  const words = applyWords(merge);
  if (end === 'concluded' && d.proposal.value?.status === 'open') {
    return {
      label: t(words.count, { count: d.counts.value.acceptedPending }),
      disabled: true,
      tooltip: t('review.merge.concluded'),
      blocked: false,
      issues: 0,
      conclude: false,
    };
  }
  const counts = d.counts.value;
  const validation = d.validation.value;
  const canApply = d.canApply.value;
  // A decided review (stage #2085): the same button concludes the proposal instead of applying.
  if (d.canConclude.value) {
    return {
      label: t('review.concludeLabel'),
      disabled: false,
      tooltip: t('review.concludeTip'),
      blocked: false,
      issues: 0,
      conclude: true,
    };
  }
  const label = t(words.count, { count: counts.acceptedPending });
  const reason = applyBlockedReason(
    store.readOnly.value,
    d.applying.value,
    counts.acceptedPending,
    validation !== null && !validation.ok,
    merge,
  );
  return {
    label,
    disabled: !canApply,
    tooltip: reason ?? t(words.tip),
    blocked: validation !== null && !validation.ok,
    issues: validation?.issues.length ?? 0,
    conclude: false,
  };
}

/**
 * The in-memory review of a merge with no conflict (stage #5229, RV8, D31): it closes by itself once the merge it
 * showed is over (committed here, discarded or ended in the terminal), having seen it in progress first.
 */
function useCloseWhenMergeEnds(
  history: GitHistory | null,
  active: boolean,
  close: () => void,
) {
  const inProgress = history !== null && history.mergeInProgress.value !== null;
  const seen = useRef(false);
  useEffect(() => {
    if (!active) return;
    if (inProgress) seen.current = true;
    else if (seen.current) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the end of the merge closes it
  }, [active, inProgress]);
}

/**
 * Conclude merge… (stage #5229, RV9, D32/D33): once a merge proposal's review ends (the bar's button, the
 * apply shortcut, the exit dialog's "Apply now" or a reload that finds it ended), the resolved line goes
 * into `MERGE_MSG` and its folder is removed, so the merge commit never carries it; for the app's own
 * merge the commit dialog opens after. A merge started in the terminal only loses the folder. A failure
 * leaves the proposal as it was and the next time the review shows it retries.
 */
function useConcludeWhenEnded(
  history: GitHistory | null,
  p: Proposal | null,
  commit: (open: boolean) => void,
) {
  const running = useRef<string | null>(null);
  const ready = history?.connection.value.status === 'ready';
  const target = mergeToConclude(history?.mergeInProgress.value ?? null, p);
  const wanted = target?.id ?? null;
  useEffect(() => {
    if (history === null || target === null || running.current === target.id) return;
    running.current = target.id;
    // The repository cannot be read: keep the ended review for when it connects (stage #5290, B2).
    if (!ready) {
      history.addPendingConclusion(target.id, target.own);
      return;
    }
    void history.concludeMerge(target.id, target.own).then((result) => {
      // `kept` (a committed folder) is as done as `concluded`: the own merge goes on to its commit.
      if (result.status === 'concluded' || result.status === 'kept') {
        if (target.own) commit(true);
      } else {
        running.current = null;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the end of the review concludes
  }, [wanted]);
}

/**
 * The ended review of a merge proposal (decision 13 of stage #5290): every ended merge proposal concludes
 * (at once while the History is `ready`, from the pending list otherwise), with a merge in progress or not. Only the app's own merge in progress
 * that names it gets the resolved line and the commit dialog (`own`).
 */
function mergeToConclude(
  progress: MergeInProgressState | null,
  p: Proposal | null,
): { readonly id: string; readonly own: boolean } | null {
  if (p === null || p.status === 'open') return null;
  // The proposal the app's own merge in progress names is its own, whatever its origin says.
  if (progress !== null && progress.ownMerge && progress.proposalId === p.id)
    return { id: p.id, own: true };
  // A restore ends like a merge with no line (stage #5290, decisions 7 and 13): the folder goes unless committed.
  const origin = reviewOrigin(p);
  const ends =
    (origin === 'merge' || origin === 'restore') && p.id !== INCOMING_REVIEW_ID;
  return ends ? { id: p.id, own: false } : null;
}

/** A restore review that ends `applied` raises the restored notice (stage #5290, E2, decision 20), once. */
function useRestoredNoticeWhenApplied(history: GitHistory | null, p: Proposal | null) {
  const noted = useRef<string | null>(null);
  useEffect(() => {
    if (p === null || p.status !== 'applied' || noted.current === p.id) return;
    noted.current = p.id;
    noteRestoreEnded(p, history);
  }, [history, p]);
}

/** What the bar of the in-memory merge review offers: Discard merge and Conclude merge… (the commit dialog). */
function IncomingActions({
  history,
  onConclude,
}: {
  readonly history: GitHistory;
  readonly onConclude: () => void;
}) {
  return (
    <>
      <MergeDiscard history={history} />
      <Button variant="primary" data-merge-conclude onClick={onConclude}>
        <Icon name="check" />
        {t('review.applyCommit')}
      </Button>
    </>
  );
}

export function ReviewBar({ onExit }: { readonly onExit: () => void }) {
  const { review, session } = useEditor();
  const compact = useMediaQuery(`(max-width: ${BREAKPOINTS.compact}px)`);
  // Below the reference width (1440px), the counts show only an icon and a number.
  const narrow = useMediaQuery(`(max-width: ${BREAKPOINTS.design - 1}px)`);
  const d = review.derived;
  const p = d.proposal.value;
  const title = useReviewTitle(p);
  const decideVisible = useDecideVisible();
  const decidable = useDecidable();
  const apply = useApplyAccepted();
  const conclude = useConcludeReview();
  const showProblem = useShowProblem();
  const applyState = useApplyState();
  const history = useProjectHistory();
  // The commit dialog is the editor's (`MergeCommitHost`): concluding removes the proposal and closes this bar.
  const setCommitting = (open: boolean): void => {
    mergeCommitRequested.value = open ? history : null;
  };
  useConcludeWhenEnded(history, p, setCommitting);
  useRestoredNoticeWhenApplied(history, p);
  const incoming = p?.id === INCOMING_REVIEW_ID;
  useCloseWhenMergeEnds(history, incoming, onExit);
  if (!p) return null;
  // The merge proposal of the merge the app has in progress: Apply and commit… takes the button's place.
  const mergeApply =
    history !== null &&
    p.status === 'open' &&
    history.mergeInProgress.value?.proposalId === p.id;
  const merge = reviewOrigin(p) === 'merge';
  const counts = d.counts.value;
  const filtered = hasActiveFilters(
    effectiveFilters(review.filters.value, session.perspective.id.value),
  );
  const shown = d.visibleIds.value.length;
  const open = p.status === 'open';
  const acceptLabel = filtered
    ? t('review.acceptShown', { count: shown })
    : t('review.acceptAll');
  const rejectLabel = filtered
    ? t('review.rejectShown', { count: shown })
    : t('review.rejectAll');
  const bulkDisabled = !open || (filtered && shown === 0);

  const bulk = merge ? (
    <MergeBulk open={open} compact={compact} />
  ) : compact ? (
    <MenuPopover label={t('review.bulk')} buttonLabel={t('review.bulkName')}>
      <Button
        role="menuitem"
        disabled={bulkDisabled}
        onClick={() => decideVisible('accepted')}
      >
        <Icon name="check" />
        {acceptLabel}
      </Button>
      <Button
        role="menuitem"
        disabled={bulkDisabled}
        onClick={() => decideVisible('rejected')}
      >
        <Icon name="close" />
        {rejectLabel}
      </Button>
    </MenuPopover>
  ) : (
    <>
      <Button
        title={filtered ? t('review.rejectShownTip') : t('review.rejectAllTip')}
        disabled={bulkDisabled}
        onClick={() => decideVisible('rejected')}
      >
        <Icon name="close" />
        {rejectLabel}
      </Button>
      <Button
        title={filtered ? t('review.acceptShownTip') : t('review.acceptAllTip')}
        disabled={bulkDisabled}
        onClick={() => decideVisible('accepted')}
      >
        <Icon name="check" />
        {acceptLabel}
      </Button>
    </>
  );

  return (
    <>
      <section class="review-bar" ref={reviewBarRef} aria-label={t('review.region')}>
        <div class="review-bar-id">
          <span class="review-badge">
            <Icon name="proposal" />
            {t('review.mode')}
          </span>
          <span class="review-bar-title" title={title}>
            {title}
          </span>
          {p.status === 'superseded' && (
            <Flag tone="warn">{t('proposals.status.superseded')}</Flag>
          )}
          {p.status === 'applied' && (
            <Flag tone="ok">{t('proposals.status.applied')}</Flag>
          )}
          {p.status === 'rejected' && (
            <Flag tone="neutral">{t('proposals.status.rejected')}</Flag>
          )}
          {!compact && p.origin && (
            <span class="review-bar-origin" title={p.origin}>
              {p.origin}
            </span>
          )}
        </div>
        {decidable && (
          <div class="review-bar-stats">
            <ProgressBar summary={counts} merge={merge} />
            {merge ? (
              <MergeStats narrow={narrow} />
            ) : (
              <>
                <Stat
                  label={t('review.count.undecided')}
                  value={counts.undecided}
                  compact={narrow}
                >
                  <DecisionMark state="undecided" decorative />
                </Stat>
                <Stat
                  label={t('review.count.accepted')}
                  value={counts.accepted}
                  compact={narrow}
                >
                  <DecisionMark state="accepted" decorative />
                </Stat>
                <Stat
                  label={t('review.count.rejected')}
                  value={counts.rejected}
                  compact={narrow}
                >
                  <DecisionMark state="rejected" decorative />
                </Stat>
                {counts.conflicts > 0 && (
                  <Stat
                    label={t('review.count.conflicts')}
                    value={counts.conflicts}
                    compact={narrow}
                    warn
                  >
                    <Icon name="warning" />
                  </Stat>
                )}
              </>
            )}
          </div>
        )}
        <div class="review-bar-actions">
          {incoming && history !== null && (
            <IncomingActions history={history} onConclude={() => setCommitting(true)} />
          )}
          {decidable && (
            <>
              {applyState.blocked && (
                /* Exception to Button: clickable problem badge (docs/DESIGN-SYSTEM.md, "Loose buttons") */
                <button
                  type="button"
                  class="flag flag-danger review-bar-problem"
                  title={t('review.problemTip')}
                  onClick={showProblem}
                >
                  <Icon name="warning" />
                  {t('review.invalidSets', { count: applyState.issues })}
                </button>
              )}
              {filtered && (
                <span class="review-bar-note">
                  <Icon name="filter" />
                  {t('review.filtersOn')}
                </span>
              )}
              {bulk}
              {merge && history !== null && <MergeDiscard history={history} />}
              {mergeApply ? (
                <MergeApplyButton
                  undecided={counts.undecided}
                  apply={applyState.conclude ? conclude : apply}
                  view={applyState}
                />
              ) : (
                <Button
                  variant="primary"
                  disabled={applyState.disabled}
                  title={`${applyState.tooltip}  ${REVIEW_KEYS.apply}`}
                  aria-keyshortcuts={ariaKeys(REVIEW_KEYS.apply)}
                  onClick={() => void (applyState.conclude ? conclude() : apply())}
                >
                  <Icon name="check" />
                  {applyState.label}
                </Button>
              )}
            </>
          )}
          <Button
            variant="ghost"
            disabled={d.applying.value}
            title={d.applying.value ? t(proposalKey(p, 'applying')) : t('review.exitTip')}
            onClick={onExit}
          >
            {t('review.exit')}
          </Button>
        </div>
        {decidable && merge && history !== null && (
          <MergeTerminalHelp history={history} />
        )}
      </section>
      <ReplacementApplyDialog />
    </>
  );
}
