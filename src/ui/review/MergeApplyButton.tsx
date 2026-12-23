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
  view,
}: {
  /** How many conflicts have no decision yet. */
  readonly undecided: number;
  /** The usual apply (or conclude): `true` when it went through. */
  readonly apply: () => Promise<boolean>;
  readonly view: ApplyView;
}) {
  const decided = undecided === 0;
  const tooltip = decided ? view.tooltip : t('review.applyCommitUndecided');
  const click = (): void => {
    void apply();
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

/** Discard merge for the app's own merge in progress; the app never discards a terminal one. */
export function MergeDiscard({ history }: { readonly history: GitHistory }) {
  const merge = history.mergeInProgress.value;
  return merge?.ownMerge ? <DiscardMergeButton history={history} /> : null;
}

/** For a merge started in the terminal, the way to abort it there, on the bar's own line (it is long). */
export function MergeTerminalHelp({ history }: { readonly history: GitHistory }) {
  const merge = history.mergeInProgress.value;
  if (merge === null || merge.ownMerge) return null;
  return (
    <span class="review-bar-note review-bar-help" data-merge-terminal-help>
      {t('history.mergeNotice.terminal')}
    </span>
  );
}
