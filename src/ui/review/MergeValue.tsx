import { t } from '../../i18n';
import {
  ENTRIES_FIELD_PREFIX,
  VALUES_FIELD_PREFIX,
  isRecord,
  projectIndex,
  typeOfAnnotation,
  type Change,
  type JsonValue,
  type Project,
  type SpecField,
} from '../../model';
import { classes } from '../controls/classes';
import type { ChangeSituation } from '../../store/derived';
import { diffRows } from './ChangePopover';
import type { DiffRow } from './DiffValue';
import { useEditor } from '../EditorContext';
import { useIconSetOf } from '../IconPickerField';
import { partsText, valueParts, type ReviewNames } from './changeText';
import { useReviewNames } from './useReview';
import { ValueLook, stacksValue } from './ValueLook';

// A conflicting field of a merge (stage #5731, decisions 15, 66 and 67): the value that will be used, from the
// decision and never from the side the canvas shows, with a tag saying whose it is.

export type MergeChoice = 'ours' | 'theirs' | 'edited';

export interface MergeField {
  readonly names: ReviewNames;
  readonly change: Change;
  readonly ours: JsonValue | undefined;
  readonly theirs: JsonValue;
  readonly base: JsonValue;
  /** The person's own value (formatVersion 21). */
  readonly edited: JsonValue | undefined;
  readonly chosen: MergeChoice | null;
  readonly locked: boolean;
}

function choiceOf(
  state: string | undefined,
  edited: JsonValue | undefined,
): MergeChoice | null {
  if (edited !== undefined) return 'edited';
  if (state === 'rejected') return 'ours';
  return state === 'accepted' ? 'theirs' : null;
}

/** The sides and the decision of a conflicting change; `null` for any other change. */
export function useMergeField(change: Change): MergeField | null {
  const { review } = useEditor();
  const names = useReviewNames();
  const situation = review.derived.situation.value.get(change.id);
  if (!names || change.kind !== 'update' || situation?.conflict !== true) return null;
  const decision = names.proposal.decisions[change.id];
  return {
    names,
    change,
    ours: situation.current,
    theirs: change.to,
    base: change.from,
    edited: decision?.value,
    chosen: choiceOf(decision?.state, decision?.value),
    locked:
      !review.decidable.value || names.proposal.status !== 'open' || situation.applied,
  };
}

/** The sides of a change with nothing to decide (applied, or the current value is still the base), read only. */
export function useChangeSides(change: Change): MergeField | null {
  const names = useReviewNames();
  if (!names || change.kind !== 'update') return null;
  return {
    names,
    change,
    ours: undefined,
    theirs: change.to,
    base: change.from,
    edited: undefined,
    chosen: null,
    locked: true,
  };
}

/**
 * The sides of a change a merge brought in with no conflict (decision 91): Ours is the value at `HEAD`, Theirs the
 * merged one and Base the common ancestor's, which a direct change has equal to Ours.
 */
export function useIncomingSides(change: Change): MergeField | null {
  const { review } = useEditor();
  const names = useReviewNames();
  const head = review.incoming.value?.head;
  if (!names || !head) return null;
  return {
    // Theirs first, then `HEAD`: a name that left with the merge is still found.
    names: { ...names, current: head, preview: names.current },
    change,
    ours: change.from,
    theirs: change.to,
    base: change.from,
    edited: undefined,
    chosen: null,
    locked: true,
  };
}

/** What a field that came in directly draws in place of its control (decision 90): the merged value, tagged Theirs. */
export function IncomingValue({ change }: { readonly change: Change }) {
  const sides = useIncomingSides(change);
  if (!sides) return null;
  return (
    <div
      class={classes('merge-value', stacksSide(sides, sides.theirs) && 'is-stacked')}
      data-incoming=""
    >
      <span class="merge-value-content">
        <SideValue merge={sides} value={sides.theirs} />
      </span>
      <span class="merge-value-tag">{t(TAG_KEY.theirs)}</span>
    </div>
  );
}

/** The projects where the change's entity, tags and targets are looked up: theirs first. */
const projectsOf = (names: ReviewNames): Project[] =>
  names.preview ? [names.preview, names.current] : [names.current];

function annotationOf(names: ReviewNames, id: string) {
  for (const p of projectsOf(names)) {
    const annotation = projectIndex(p).annotations.get(id);
    if (annotation) return { project: p, annotation };
  }
  return null;
}

/** The field of the type behind `values.<key>`; `null` for a name, a pair and what has no typed field. */
function specFieldOf(names: ReviewNames, change: Change): SpecField | null {
  const found = annotationOf(names, change.entityId);
  if (!found || !change.field?.startsWith(VALUES_FIELD_PREFIX)) return null;
  const key = change.field.slice(VALUES_FIELD_PREFIX.length);
  const resolved = typeOfAnnotation(found.project, found.annotation);
  return resolved?.type.fields.find((f) => f.key === key) ?? null;
}

/** A field that has a look of its own (`ValueLook`); the others are written as the Changes list writes them. */
function hasLook(field: string): boolean {
  return (
    field === 'name' ||
    field.startsWith(VALUES_FIELD_PREFIX) ||
    field.startsWith(ENTRIES_FIELD_PREFIX)
  );
}

/** Whether this side's value goes on a line of its own (decision 72). */
export function stacksSide(merge: MergeField, value: JsonValue | undefined): boolean {
  if (!hasLook(merge.change.field ?? '')) return false;
  return stacksValue(specFieldOf(merge.names, merge.change), value);
}

const pairKey = (value: JsonValue | undefined): string | null =>
  value !== null && isRecord(value) && typeof value.key === 'string' ? value.key : null;

/** The key of a pair, shown only when the sides do not agree on it. */
function keyPrefix(merge: MergeField, value: JsonValue | undefined): string {
  if (!merge.change.field?.startsWith(ENTRIES_FIELD_PREFIX)) return '';
  const keys = [merge.ours, merge.theirs, merge.base, merge.edited]
    .map(pairKey)
    .filter((k) => k !== null);
  const key = pairKey(value);
  return key !== null && new Set(keys).size > 1 ? `${key}: ` : '';
}

/** The value of one side (ours, theirs, base or edited) of a conflict. */
export function SideValue({
  merge,
  value,
}: {
  readonly merge: MergeField;
  readonly value: JsonValue | undefined;
}) {
  const { names, change } = merge;
  const found = annotationOf(names, change.entityId);
  const iconSet = useIconSetOf(found?.annotation.type?.specId);
  const field = change.field ?? '';
  if (!hasLook(field)) {
    return <span class="value-look">{partsText(valueParts(names, change, value))}</span>;
  }
  if (field.startsWith(ENTRIES_FIELD_PREFIX) && value === null) {
    return <span class="value-look muted">{t('review.pop.notThere')}</span>;
  }
  const sides = [merge.ours, merge.theirs, merge.base, merge.edited].filter(
    (side) => side !== undefined && side !== null && side !== '',
  );
  return (
    <>
      {keyPrefix(merge, value)}
      <ValueLook
        field={specFieldOf(names, change)}
        value={value}
        projects={projectsOf(names)}
        iconSet={iconSet}
        sides={sides}
      />
    </>
  );
}

/**
 * The rows of an expanded entry of Changes in a merge: each value with its look (decision 22), with nothing struck
 * and no green or red (decisions 9 and 16).
 */
export function mergeDiffRows(
  names: ReviewNames,
  change: Change,
  situation: ChangeSituation | undefined,
): DiffRow[] {
  const rows = diffRows(names, change, situation).map((row) =>
    row.kind === 'current' ? row : { ...row, kind: 'same' as const },
  );
  const edited = names.proposal.decisions[change.id]?.value;
  if (edited !== undefined) {
    rows.push({
      kind: 'same',
      label: t('review.merge.edit.badge'),
      parts: valueParts(names, change, edited),
    });
  }
  if (change.kind !== 'update' || !hasLook(change.field ?? '')) return rows;
  const merge: MergeField = {
    names,
    change,
    ours: situation?.current,
    theirs: change.to,
    base: change.from,
    edited,
    chosen: null,
    locked: true,
  };
  // By label, since every side but the current one is drawn the same.
  const values = new Map<string, JsonValue | undefined>([
    [t('review.merge.diff.current'), merge.ours],
    [t('review.merge.diff.before'), merge.base],
    [t('review.merge.diff.after'), merge.theirs],
    [t('review.merge.edit.badge'), merge.edited],
  ]);
  return rows.map((row) => ({
    ...row,
    look: <SideValue merge={merge} value={values.get(row.label)} />,
  }));
}

const TAG_KEY = {
  ours: 'review.merge.side.ours',
  theirs: 'review.merge.side.theirs',
  edited: 'review.merge.edit.badge',
  none: 'review.merge.mark.none',
} as const;

/** What a conflicting field draws in place of its control: the value that will be used and its tag. */
export function MergeValue({ change }: { readonly change: Change }) {
  const merge = useMergeField(change);
  if (!merge) return null;
  const { chosen } = merge;
  const value = chosen === null ? undefined : merge[chosen];
  return (
    <div
      class={classes('merge-value', stacksSide(merge, value) && 'is-stacked')}
      data-merge-value={chosen ?? 'none'}
    >
      <span class="merge-value-content">
        {chosen !== null && <SideValue merge={merge} value={value} />}
      </span>
      <span class="merge-value-tag">{t(TAG_KEY[chosen ?? 'none'])}</span>
    </div>
  );
}
