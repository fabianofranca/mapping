import { t } from '../../i18n';
import { Segmented } from '../controls';
import { MERGE_KEYS, type DecisionValue } from './DecisionControl';

// "Ours | Theirs" of a merge review (stage #5229, RV6): the merge's own decision control. Ours is
// the `rejected` decision (keeps the current value), Theirs is `accepted` (takes the other side);
// no side is chosen until the reviewer picks one, and pressing the chosen side again clears it.
// It publishes `data-merge-side` (the chosen side, or `none`) on its root.

type Side = 'ours' | 'theirs';

const DECISION_OF: Readonly<Record<Side, 'accepted' | 'rejected'>> = {
  ours: 'rejected',
  theirs: 'accepted',
};

function sideOf(value: DecisionValue): Side | null {
  if (value === 'rejected') return 'ours';
  return value === 'accepted' ? 'theirs' : null;
}

export function MergeSide({
  value,
  name,
  onDecide,
  disabled,
  edited,
}: {
  readonly value: DecisionValue;
  /** Name of the target, the group's accessible name. */
  readonly name: string;
  readonly onDecide: (next: DecisionValue) => void;
  readonly disabled?: boolean;
  /** The conflict carries the person's own value (formatVersion 21): neither side is chosen. */
  readonly edited?: boolean;
}) {
  const side: Side | null = edited === true ? null : sideOf(value);
  return (
    <span
      class="merge-side"
      data-merge-side={edited === true ? 'edited' : (sideOf(value) ?? 'none')}
    >
      <Segmented<Side>
        label={name}
        value={side}
        disabled={disabled}
        items={[
          {
            id: 'ours',
            label: t('review.merge.side.ours'),
            showLabel: true,
            tooltip: t('review.merge.pop.keepCurrent'),
            shortcut: MERGE_KEYS.ours,
          },
          {
            id: 'theirs',
            label: t('review.merge.side.theirs'),
            showLabel: true,
            tooltip: t('review.merge.pop.overwrite'),
            shortcut: MERGE_KEYS.theirs,
          },
        ]}
        onSelect={(chosen) => onDecide(chosen === side ? null : DECISION_OF[chosen])}
      />
    </span>
  );
}
