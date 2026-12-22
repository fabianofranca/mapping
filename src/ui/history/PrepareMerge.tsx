import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { MergeCandidate, UnpreparedPlan } from '../../store/gitMerge';
import type { GitHistory, PrepareMergeResult } from '../../store/gitHistory';
import { DiscardMergeButton } from './MergeInProgressNotice';
import { incompleteStepText, repoRefusalText } from './mergeText';

// The Prepare merge click of the Merge branch dialog (stage #4763, GW5, decision 25): it asks for
// the write permission from the click, starts the merge and says how it went. Published as
// `data-merge-prepare-status` (`running`, `failed`, `incomplete`) with `data-merge-prepare-failure`
// and `data-merge-incomplete` on the messages.

export type PrepareState =
  | { readonly status: 'idle' }
  | { readonly status: 'running' }
  | { readonly status: 'failed'; readonly text: string }
  | { readonly status: 'incomplete'; readonly text: string };

const IDLE: PrepareState = { status: 'idle' };

/** What a merge that did not start says (`null` for the outcomes that carry on). */
function failureText(result: PrepareMergeResult): string | null {
  switch (result.status) {
    case 'permission':
      return t('history.merge.prepareFail.permission');
    case 'refused':
      return repoRefusalText(result.refusal);
    case 'error':
      return t('history.merge.prepareFail.error');
    default:
      return null;
  }
}

export interface PrepareHandlers {
  /**
   * The merge started: `noConflict` goes to the commit dialog, or, with `review`, to the in-memory review of
   * what comes in (RV8); else to the review of `proposalId`.
   */
  readonly onPrepared: (
    noConflict: boolean,
    proposalId: string | null,
    review: boolean,
    /** The revision the session adopted the merged project at. */
    revision?: number,
  ) => void;
  /** The plan was recomputed and is no longer ready: the preview shows it instead. */
  readonly onPlan: (plan: UnpreparedPlan) => void;
}

function settle(result: PrepareMergeResult, handlers: PrepareHandlers): PrepareState {
  const failed = failureText(result);
  if (failed !== null) return { status: 'failed', text: failed };
  if (result.status === 'plan') {
    handlers.onPlan(result.plan);
  } else if (result.status === 'incomplete') {
    const text = t('history.merge.incomplete', { step: incompleteStepText(result.step) });
    return { status: 'incomplete', text };
  } else if (result.status === 'prepared') {
    handlers.onPrepared(
      result.noConflict,
      result.proposalId,
      result.review,
      result.revision,
    );
  }
  return IDLE;
}

export function usePrepareMerge(history: GitHistory, handlers: PrepareHandlers) {
  const [state, setState] = useState<PrepareState>(IDLE);
  // The permission prompt needs the click's user activation: nothing is awaited before the call.
  // `review`: stop before the commit and show what comes in (a merge with no conflict, D9). Without it the call is as it was.
  const run = (candidate: MergeCandidate, review = false): void => {
    setState({ status: 'running' });
    const done = (result: PrepareMergeResult): void => setState(settle(result, handlers));
    const prepared = review
      ? history.prepareMerge(candidate, { review: true })
      : history.prepareMerge(candidate);
    void prepared.then(done, () => done({ status: 'error' }));
  };
  return { state, run, reset: () => setState(IDLE) };
}

export function PrepareOutcome({
  state,
  history,
}: {
  readonly state: PrepareState;
  readonly history: GitHistory;
}) {
  if (state.status === 'running') {
    return (
      <p class="muted" role="status">
        {t('history.merge.preparing')}
      </p>
    );
  }
  if (state.status === 'failed') {
    return (
      <p class="field-error" role="alert" data-merge-prepare-failure>
        {state.text}
      </p>
    );
  }
  if (state.status !== 'incomplete') return null;
  return (
    <div class="merge-incomplete" data-merge-incomplete>
      <p class="field-error" role="alert">
        {state.text}
      </p>
      {history.mergeInProgress.value?.ownMerge === true && (
        <DiscardMergeButton history={history} />
      )}
    </div>
  );
}
