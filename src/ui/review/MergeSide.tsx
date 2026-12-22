import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import { Segmented, type SegmentedItem } from '../controls';
import { useClickSource } from './clickSource';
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
  disabledReason,
  describedBy,
  oursRef,
  theirsRef,
  onDecidedByKeyboard,
}: {
  readonly value: DecisionValue;
  /** Name of the target, the group's accessible name. */
  readonly name: string;
  readonly onDecide: (next: DecisionValue) => void;
  readonly disabled?: boolean;
  /** The conflict carries the person's own value (formatVersion 21): neither side is chosen. */
  readonly edited?: boolean;
  /** Said by the tooltips of the disabled sides. */
  readonly disabledReason?: string | undefined;
  /** Id of the text that explains the reason. */
  readonly describedBy?: string | undefined;
  /** Filled with the buttons, for the caller to give one the focus. */
  readonly oursRef?: RefObject<HTMLButtonElement | null>;
  readonly theirsRef?: RefObject<HTMLButtonElement | null>;
  /** A side picked by keyboard: the caller may redraw the pair and restore the focus. */
  readonly onDecidedByKeyboard?: ((side: Side) => void) | undefined;
}) {
  const side: Side | null = edited === true ? null : sideOf(value);
  const click = useClickSource();
  const root = useRef<HTMLSpanElement>(null);
  // `Segmented` draws the two buttons in the order of the items; the refs are read after its commit.
  useLayoutEffect(() => {
    const [ours, theirs] = root.current?.querySelectorAll('button') ?? [];
    if (oursRef) oursRef.current = ours ?? null;
    if (theirsRef) theirsRef.current = theirs ?? null;
  });
  const why = disabled ? disabledReason : undefined;
  const item = (id: Side, tooltip: string): SegmentedItem<Side> => ({
    id,
    label: t(`review.merge.side.${id}`),
    showLabel: true,
    tooltip: why ?? tooltip,
    shortcut: MERGE_KEYS[id],
    ...(disabled && describedBy !== undefined && { describedBy }),
  });
  return (
    <span
      ref={root}
      onKeyDown={click.handlers.onKeyDown}
      onPointerDown={click.handlers.onPointerDown}
      onBlurCapture={click.handlers.onBlur}
      class="merge-side"
      data-merge-side={edited === true ? 'edited' : (sideOf(value) ?? 'none')}
    >
      <Segmented<Side>
        label={name}
        value={side}
        disabled={disabled}
        items={[
          item('ours', t('review.merge.pop.keepCurrent')),
          item('theirs', t('review.merge.pop.overwrite')),
        ]}
        onSelect={(chosen) => {
          if (click.takeKeyboard()) onDecidedByKeyboard?.(chosen);
          onDecide(chosen === side ? null : DECISION_OF[chosen]);
        }}
      />
    </span>
  );
}
