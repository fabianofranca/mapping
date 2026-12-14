import { t } from '../../i18n';
import type { GitHistory } from '../../store/gitHistory';
import { Button } from '../controls';
import { DiscardMergeButton } from '../history/MergeInProgressNotice';
import { Icon } from '../icons';

// "Apply and commit…" (stage #4763, GW5, decision 30): in the review of the merge proposal that the
// repository's `MERGE_MSG` names, while that merge is in progress, it replaces "Apply accepted". It
// is enabled once every conflict has a decision, runs the usual apply (or concludes a review that
// rejected everything) and then asks the bar to open the commit dialog. It publishes `data-review-apply-commit`.

interface ApplyView {
  readonly disabled: boolean;
  readonly tooltip: string;
}

export function MergeApplyButton({
  undecided,
  apply,
  conclude,
  view,
  onApplied,
}: {
  /** How many conflicts have no decision yet. */
  readonly undecided: number;
  /** The usual apply (or conclude): `true` when it went through. */
  readonly apply: () => Promise<boolean>;
  /** After the apply, Conclude merge… (D32): the resolved line goes into `MERGE_MSG` and the folder is removed; `true` when done. */
  readonly conclude: () => Promise<boolean>;
  readonly view: ApplyView;
  /** After the apply: the bar opens the commit dialog (the button itself goes once the proposal closes). */
  readonly onApplied: () => void;
}) {
  const decided = undecided === 0;
  const tooltip = decided ? view.tooltip : t('review.applyCommitUndecided');
  const click = (): void => {
    void apply()
      .then((done) => done && conclude())
      .then((done) => done && onApplied());
  };
  return (
    <Button
      variant="primary"
      data-review-apply-commit
      disabled={!decided || view.disabled}
      title={decided && !view.disabled ? t('review.applyCommitTip') : tooltip}
      onClick={click}
    >
      <Icon name="check" />
      {t('review.applyCommit')}
    </Button>
  );
}

/**
 * What the bar adds for the merge in progress: Discard merge for the app's own merge, and for a merge
 * started in the terminal the way to abort it there (the app never discards it).
 */
export function MergeDiscard({ history }: { readonly history: GitHistory }) {
  const merge = history.mergeInProgress.value;
  if (merge === null) return null;
  if (merge.ownMerge) return <DiscardMergeButton history={history} />;
  return (
    <span class="review-bar-note" data-merge-terminal-help>
      {t('history.mergeNotice.terminal')}
    </span>
  );
}
