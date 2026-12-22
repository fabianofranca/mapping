import type { ComponentChildren, Ref } from 'preact';
import { useRef } from 'preact/hooks';
import { t } from '../../i18n';
import type { Change, JsonValue } from '../../model';
import { Button } from '../controls';
import { classes } from '../controls/classes';
import { ariaKeys } from '../../app/shortcuts';
import { markFieldLabel } from './ChangePopover';
import { MERGE_KEYS } from './DecisionControl';
import { MergeEdit } from './MergeEdit';
import {
  SideValue,
  stacksSide,
  useChangeSides,
  useIncomingSides,
  useMergeField,
  type MergeField,
} from './MergeValue';
import { useDecide, useDecideEdited } from './useReview';
import { useEditor } from '../EditorContext';
import { editTarget } from '../../store/editDraft';

// The list of options of a conflicting field (stage #5731, decisions 17 to 19, 68 and 69): a radio group with one
// tappable line per option (Ours, Theirs and, for what can be edited, the person's own value), and Base below, for
// reference. Arrows move, Space or Enter chooses, and choosing the chosen side again clears it.

const STEP: Readonly<Record<string, number>> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

function moveInGroup(e: KeyboardEvent & { readonly currentTarget: HTMLElement }) {
  const step = STEP[e.key];
  const radios = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const at = radios.indexOf(e.target as HTMLElement);
  if (step === undefined || at < 0) return;
  e.preventDefault();
  e.stopPropagation();
  radios[(at + step + radios.length) % radios.length]?.focus();
}

function Option({
  checked,
  tabbable,
  stacked,
  label,
  title,
  shortcut,
  locked,
  edited,
  buttonRef,
  onSelect,
  children,
}: {
  readonly checked: boolean;
  readonly tabbable: boolean;
  readonly stacked: boolean;
  readonly label: string;
  readonly title: string;
  readonly shortcut?: string;
  readonly locked: boolean;
  readonly edited?: boolean;
  readonly buttonRef?: Ref<HTMLButtonElement>;
  readonly onSelect: () => void;
  readonly children?: ComponentChildren;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      class={classes('merge-option', stacked && 'is-stacked')}
      role="radio"
      aria-checked={checked}
      aria-disabled={locked || undefined}
      aria-keyshortcuts={ariaKeys(shortcut)}
      data-merge-edited={edited ? '' : undefined}
      tabIndex={tabbable ? 0 : -1}
      title={title}
      {...(buttonRef && { buttonRef })}
      onClick={() => {
        if (!locked) onSelect();
      }}
    >
      <span class="merge-option-dot" aria-hidden="true" />
      <span class="merge-option-label">{label}</span>
      {children}
    </Button>
  );
}

const SIDES = [
  {
    side: 'ours',
    state: 'rejected',
    label: 'review.merge.side.ours',
    title: 'review.merge.pop.keepCurrent',
  },
  {
    side: 'theirs',
    state: 'accepted',
    label: 'review.merge.side.theirs',
    title: 'review.merge.pop.overwrite',
  },
] as const;

function SideOptions({
  merge,
  onChoose,
}: {
  readonly merge: MergeField;
  readonly onChoose: (state: 'accepted' | 'rejected' | null) => void;
}) {
  return (
    <>
      {SIDES.map(({ side, state, label, title }) => {
        const checked = merge.chosen === side;
        return (
          <Option
            key={side}
            checked={checked}
            tabbable={checked || (merge.chosen === null && side === 'ours')}
            stacked={stacksSide(merge, merge[side])}
            label={t(label)}
            title={t(title)}
            shortcut={MERGE_KEYS[side]}
            locked={merge.locked}
            onSelect={() => onChoose(checked ? null : state)}
          >
            <SideValue merge={merge} value={merge[side]} />
          </Option>
        );
      })}
    </>
  );
}

/** The Edit line: "another value…" until there is a saved edit, then "Edited" with the value. */
function EditOption({
  merge,
  buttonRef,
  onOpen,
}: {
  readonly merge: MergeField;
  readonly buttonRef: Ref<HTMLButtonElement>;
  readonly onOpen: () => void;
}) {
  const edited = merge.chosen === 'edited';
  return (
    <Option
      checked={edited}
      tabbable={edited}
      stacked={edited && stacksSide(merge, merge.edited)}
      label={t(edited ? 'review.merge.edit.badge' : 'review.merge.edit.other')}
      title={t('review.merge.pop.edit')}
      locked={merge.locked}
      edited={edited}
      buttonRef={buttonRef}
      onSelect={onOpen}
    >
      {edited && <SideValue merge={merge} value={merge.edited} />}
    </Option>
  );
}

/** One reference line under a label: `Base: …`. */
function SideLine({
  merge,
  label,
  value,
}: {
  readonly merge: MergeField;
  readonly label:
    'review.merge.edit.base' | 'review.merge.side.ours' | 'review.merge.side.theirs';
  readonly value: JsonValue;
}) {
  return (
    <p class="merge-options-base">
      {`${t(label)}: `}
      <SideValue merge={merge} value={value} />
    </p>
  );
}

/** The open area of a field that came in directly (decision 91): Ours, Theirs and Base, with no control. */
export function IncomingSides({ change }: { readonly change: Change }) {
  const sides = useIncomingSides(change);
  if (!sides) return null;
  return (
    <div class="merge-options">
      <p class="merge-options-title">{t('review.incoming.title')}</p>
      <SideLine merge={sides} label="review.merge.side.ours" value={sides.ours ?? null} />
      <SideLine merge={sides} label="review.merge.side.theirs" value={sides.theirs} />
      <SideLine merge={sides} label="review.merge.edit.base" value={sides.base} />
    </div>
  );
}

/** A change that is not a conflict has nothing to choose: its values, with nothing struck (decision 16). */
function MergeSides({ change }: { readonly change: Change }) {
  const sides = useChangeSides(change);
  if (!sides) return null;
  return (
    <div class="merge-options">
      <SideLine merge={sides} label="review.merge.edit.base" value={sides.base} />
      <SideLine merge={sides} label="review.merge.side.theirs" value={sides.theirs} />
    </div>
  );
}

/** The keys (1, 2, Backspace) act on the selection: focus on a field's lines selects its change. */
function useSelectOnFocus(changeId: string): () => void {
  const { review } = useEditor();
  return () => {
    const now = review.selected.peek();
    if (!(now?.level === 'change' && now.id === changeId)) {
      review.select({ level: 'change', id: changeId });
    }
  };
}

/** The draft of the field's "Edit": opened by the Edit line, closed by Save, Cancel or a side. */
function useEdit(change: Change) {
  const { review, store } = useEditor();
  const decideEdited = useDecideEdited();
  const line = useRef<HTMLButtonElement>(null);
  const project = store.committed.value;
  return {
    line,
    editable: project !== null && editTarget(project, change) !== null,
    draft: review.drafts.value.get(change.id),
    open: () => review.openDraft(change.id),
    close: (value?: JsonValue) => {
      // Save leaves the draft to the store, which brings it back if the write is refused.
      if (value === undefined) review.dropDraft(change.id);
      else void decideEdited(change.id, value);
      line.current?.focus();
    },
  };
}

export function MergeOptions({
  change,
  field,
}: {
  readonly change: Change;
  readonly field: string;
}) {
  const merge = useMergeField(change);
  const decide = useDecide();
  const edit = useEdit(change);
  const selectChange = useSelectOnFocus(change.id);
  if (!merge) return <MergeSides change={change} />;
  return (
    <div class="merge-options" data-options-of={change.id} onFocusCapture={selectChange}>
      <div
        class="merge-options-list"
        role="radiogroup"
        aria-label={markFieldLabel(merge.names, { change, field, part: false })}
        data-merge-side={merge.chosen ?? 'none'}
        onKeyDown={moveInGroup}
      >
        <SideOptions
          merge={merge}
          onChoose={(state) => void decide({ level: 'change', id: change.id }, state)}
        />
        {edit.editable && (
          <EditOption merge={merge} buttonRef={edit.line} onOpen={edit.open} />
        )}
      </div>
      {edit.draft && !merge.locked && (
        <MergeEdit draft={edit.draft} onSave={edit.close} onCancel={() => edit.close()} />
      )}
      <SideLine merge={merge} label="review.merge.edit.base" value={merge.base} />
    </div>
  );
}
