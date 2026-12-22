import { t } from '../../i18n';
import { Segmented } from '../controls';
import { MERGE_KEYS, type DecisionValue } from './DecisionControl';

// "Ours | Theirs" of a merge review (stage #5229, RV6): the merge's own decision control. Ours is
// the `rejected` decision (keeps the current value), Theirs is `accepted` (takes the other side);
// no side is chosen until the reviewer picks one, and pressing the chosen side again clears it.
// It publishes `data-merge-side` (the chosen side, or `none`) on its root.

type Side = 'ours' | 'theirs' | 'edit';

const DECISION_OF: Readonly<Record<'ours' | 'theirs', 'accepted' | 'rejected'>> = {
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
  editing,
  onEdit,
}: {
  readonly value: DecisionValue;
  /** Name of the target, the group's accessible name. */
  readonly name: string;
  readonly onDecide: (next: DecisionValue) => void;
  readonly disabled?: boolean;
  /** The conflict carries the person's own value (formatVersion 21): "Editar" is the chosen side. */
  readonly edited?: boolean;
  /** The editor is open: "Editar" shows as chosen until it saves or cancels. */
  readonly editing?: boolean;
  /** "Editar": opens the editor. Without it the control has only two sides (a field that cannot be edited). */
  readonly onEdit?: () => void;
}) {
  const side: Side | null = edited === true || editing === true ? 'edit' : sideOf(value);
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
          ...(onEdit === undefined
            ? []
            : [
                {
                  id: 'edit' as const,
                  label: t('review.merge.side.edit'),
                  showLabel: true,
                  tooltip: t('review.merge.pop.edit'),
                },
              ]),
        ]}
        onSelect={(chosen) => {
          if (chosen === 'edit') {
            if (editing !== true) onEdit?.();
            return;
          }
          onDecide(chosen === side ? null : DECISION_OF[chosen]);
        }}
      />
    </span>
  );
}
