import { t } from '../../i18n';
import { Button } from '../controls';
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
  onApplied,
}: {
  /** How many conflicts have no decision yet. */
  readonly undecided: number;
  /** The usual apply (or conclude): `true` when it went through. */
  readonly apply: () => Promise<boolean>;
  readonly view: ApplyView;
  /** After the apply: the bar opens the commit dialog (the button itself goes once the proposal closes). */
  readonly onApplied: () => void;
}) {
  const decided = undecided === 0;
  const tooltip = decided ? view.tooltip : t('review.applyCommitUndecided');
  const click = (): void => {
    void apply().then((done) => done && onApplied());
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
