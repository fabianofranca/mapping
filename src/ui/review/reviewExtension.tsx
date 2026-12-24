import { computed, type ReadonlySignal } from '@preact/signals';
import { t } from '../../i18n';
import {
  ENTRIES_FIELD_PREFIX,
  VALUES_FIELD_PREFIX,
  annotationsOf,
  arrowLinksOf,
  changeLayerId,
  findTableRow,
  isSectionRow,
  isRecord,
  projectIndex,
  type Annotation,
  type Change,
  type JsonValue,
  type RowParent,
  type Layer,
  type Project,
  type Proposal,
  type TableRow,
  walkTableTree,
} from '../../model';
import { getIn, toPath } from '../../model/objectPath';
import { jsonEqual } from '../../model/proposalValues';
import {
  reviewSide,
  type EntityChanges,
  type FieldChangeIndex,
  type ReviewView,
} from '../../store/derived';
import type { DetailsSection } from '../../store/ui';
import { Button } from '../controls';
import type {
  DetailsExtension,
  RemovedAnnotation,
  RemovedEntry,
  TableRowCounts,
  TableRowsExtra,
} from '../DetailsExtension';
import { annotationDisplayName, annotationSummary } from '../typedText';
import {
  FieldChangeBelow,
  FieldChangeFlag,
  FieldChangeRow,
  IncomingBelow,
  IncomingFlag,
  IncomingRow,
} from './FieldChange';
import { IncomingValue, MergeValue } from './MergeValue';
import { ChangeMark } from './ChangeMark';
import { useEditor } from '../EditorContext';
import { Flag } from './Flag';
import { reviewKey } from './mergeText';
import { removalFlag } from './removalState';
import { useReviewOrigin } from './useReview';
import { OtherChangesSection } from './OtherChanges';
import { WholeDecision } from './ReviewHeader';
import { ChangedControls, changedFieldIds } from './ReviewSummary';

// The review in the Details extension point (phase 9.5): builds, for the shown item, what the
// normal panel asks field by field (markers, badges, ghosts, sections that open, hidden
// layers). It reads only the "changes by entity and field" index
// (`review.derived.fieldIndex`) and the projects; the decisions stay with each marker, the
// header and the badges (components that read the derived state), so deciding does not
// rebuild the extension or the panel.

/** A layer with more annotations than this starts collapsed, with only the headers (E17). */
export const BIG_LAYER = 8;
/** Headers shown at first in a group, and how many "Show more" adds each time. */
export const PAGE_FIRST = 12;
export const PAGE_STEP = 20;

/**
 * Fields that have a place in the normal panel; the entity's other changes (source, lock,
 * marking image swap, image position) stay outside the markers.
 */
export const PANEL_FIELDS: Readonly<Record<'marking' | 'image', ReadonlySet<string>>> = {
  marking: new Set(['name', 'rect', 'parentId']),
  image: new Set(['name', 'file', 'markingColor']),
};

/** The changes of an item that has no field in the panel (the "Other changes" cards). */
export function otherChangeIds(
  index: FieldChangeIndex,
  kind: 'marking' | 'image',
  id: string,
): string[] {
  const e = index.entities.get(id);
  if (!e) return [];
  return [...e.fields]
    .filter(([field]) => !PANEL_FIELDS[kind].has(field))
    .map(([, c]) => c.id);
}

/**
 * The sections that hide the change (to open when reaching it from the Proposals window): the
 * panel field, "Other changes", or the annotation with its layer and the Annotations. The
 * creation or removal of the item itself is in no section (it is the header).
 */
export function sectionsForChange(
  c: Change,
  args: Pick<ReviewExtensionArgs, 'kind' | 'id' | 'project' | 'current'>,
): DetailsSection[] {
  if (c.entity === 'annotation') {
    const layer = changeLayerId(c, args.project) ?? changeLayerId(c, args.current);
    return [
      { kind: 'annotations' },
      ...(layer === null ? [] : [{ kind: 'layer', id: layer } as const]),
      { kind: 'annotation', id: c.entityId },
    ];
  }
  if (c.entity === args.kind && c.entityId === args.id) {
    if (c.field === null) return [];
    return [{ kind: PANEL_FIELDS[args.kind].has(c.field) ? args.kind : 'others' }];
  }
  return [{ kind: 'others' }];
}

/** How many changes the entity has (a creation or removal counts as one). */
function entityCount(e: EntityChanges | undefined): number {
  return e ? e.fields.size + (e.whole ? 1 : 0) : 0;
}

export interface ReviewExtensionArgs {
  readonly kind: 'marking' | 'image';
  readonly id: string;
  /** The project the panel shows (the one in view, or the other side if the item is not in it). */
  readonly project: Project;
  /** The current project (where the annotations and the outgoing pairs come from). */
  readonly current: Project;
  readonly index: FieldChangeIndex;
  /** What a merge brought in with no conflict (decision 89); empty outside a merge. */
  readonly incoming: FieldChangeIndex;
  readonly view: ReviewView;
  readonly onShowCurrent: () => void;
  /** The open proposal (the name is struck through only while the removal is not rejected). */
  readonly proposal: ReadonlySignal<Proposal | null>;
  /** The item has a node in the review tree (something to decide): it has a header. */
  readonly hasNode: boolean;
  /** Annotation of the selected change, which cannot stay beyond "show more". */
  readonly reveal: ReadonlySignal<string | null>;
  /**
   * The "how it would look" with all changes (`review.derived.fullPreview`): where the
   * created-and-rejected annotation comes from, which the Proposed view lacks. Read only when
   * there is one.
   */
  readonly full: () => Project | null;
  /** The conflicting changes of a merge review; empty in every other review. */
  readonly mergeConflicts: ReadonlySignal<ReadonlySet<string>>;
}

/** Annotations of changes of this marking, by layer (in the shown project). */
function changesByLayer(
  args: Pick<ReviewExtensionArgs, 'kind' | 'id' | 'project' | 'current' | 'index'>,
): Map<string, Change[]> {
  const result = new Map<string, Change[]>();
  if (args.kind !== 'marking') return result;
  const list = [
    ...(args.index.annotationsOf.get(args.id) ?? []),
    ...(args.index.leaving.get(args.id) ?? []).filter((c) => c.kind !== 'remove'),
  ];
  for (const c of list) {
    const layer = changeLayerId(c, args.project) ?? changeLayerId(c, args.current);
    if (layer === null) continue;
    const bucket = result.get(layer);
    if (bucket) bucket.push(c);
    else result.set(layer, [c]);
  }
  return result;
}

/**
 * A subfield of an object field (`values.<field>.<inner>…`): the review records one change for the whole top-level field,
 * so the subfield is read inside that change (decision 25 of #4557). `null` for any other field.
 */
function subfieldOf(field: string): { top: string; rest: readonly string[] } | null {
  if (!field.startsWith(VALUES_FIELD_PREFIX)) return null;
  const [first, ...rest] = toPath(field.slice(VALUES_FIELD_PREFIX.length));
  return first !== undefined && rest.length > 0
    ? { top: `${VALUES_FIELD_PREFIX}${first}`, rest }
    : null;
}

/** The object's change, shown at each subfield that differs between the current and the proposed value. */
function changedSubfieldMark(
  e: EntityChanges,
  field: string,
  sub: NonNullable<ReturnType<typeof subfieldOf>>,
) {
  const c = e.fields.get(sub.top);
  if (!c || jsonEqual(getIn(c.from, sub.rest), getIn(c.to, sub.rest))) return null;
  return <FieldChangeFlag change={c} field={field} />;
}

/**
 * The marker a changed subfield's cell is styled and clicked by: the panel of the object's change shows once, under
 * the object's heading, so this one draws none.
 */
function changedSubfieldMarker(e: EntityChanges, field: string) {
  const sub = subfieldOf(field);
  const c = sub && !e.whole ? e.fields.get(sub.top) : undefined;
  if (!sub || !c || jsonEqual(getIn(c.from, sub.rest), getIn(c.to, sub.rest)))
    return null;
  return <div class="field-change" data-field-change="" data-change={c.id} />;
}

/** The rows that left, each with the id of the nearest row before it in the old list that is still here. */
export function removedAfterSurvivor(
  fromRows: readonly TableRow[],
  to: ReadonlySet<string>,
): { readonly row: TableRow; readonly after: string | null }[] {
  const result: { row: TableRow; after: string | null }[] = [];
  let after: string | null = null;
  for (const row of fromRows) {
    if (to.has(row._id)) after = row._id;
    else result.push({ row, after });
  }
  return result;
}

/** The rows (records with an `_id`) of a table level. */
function rowsOf(value: JsonValue): TableRow[] {
  return Array.isArray(value)
    ? value.filter(
        (r): r is TableRow => isRecord(r) && typeof (r as TableRow)._id === 'string',
      )
    : [];
}

/** A cell's value as text, for "Before …" (a nested table has its own level). */
function cellText(value: JsonValue | undefined): string {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** The columns of `row` whose value differs from `old`'s (a nested table has its own level), with the text before. */
function changedColumns(old: TableRow, row: TableRow): Map<string, string> {
  const cells = new Map<string, string>();
  for (const key of Object.keys(row).filter((k) => !k.startsWith('_'))) {
    const a: JsonValue = old[key] ?? null;
    const b: JsonValue = row[key] ?? null;
    if (!Array.isArray(a) && !Array.isArray(b) && !jsonEqual(a, b)) {
      cells.set(key, cellText(a));
    }
  }
  return cells;
}

/** The cells that differ between the rows both sides have: row id, then column key, with the text before. */
function changedCellsOf(
  from: readonly TableRow[],
  to: readonly TableRow[],
): Map<string, Map<string, string>> {
  const before = new Map(from.map((r) => [r._id, r]));
  const result = new Map<string, Map<string, string>>();
  for (const row of to) {
    const old = before.get(row._id);
    const cells = old ? changedColumns(old, row) : null;
    if (cells && cells.size > 0) result.set(row._id, cells);
  }
  return result;
}

/** An annotation that goes away, in the place where it was (Proposed view). */
function RemovedAnnotationCard({
  project,
  annotation,
  change,
  onShowCurrent,
}: {
  readonly project: Project;
  readonly annotation: Annotation;
  readonly change: Change;
  readonly onShowCurrent: (() => void) | null;
}) {
  const { review } = useEditor();
  const flag = removalFlag(
    change,
    review.derived.proposal.value,
    review.derived.situation.value,
  );
  const merge = useReviewOrigin();
  const rejectedCreation = change.kind === 'create';
  const field = change.kind === 'update' ? 'markingId' : '';
  return (
    <div class="annotation annotation-removed" data-annotation={annotation.id}>
      <div class="annotation-header">
        <ChangeMark change={change} field={field} part={false} />
        <del class="annotation-removed-name">
          {annotationDisplayName(project, annotation)}
        </del>
        {flag === 'pending' && (
          <Flag icon="minus">{t('review.panel.willBeRemoved')}</Flag>
        )}
        {flag === 'removed' && (
          <Flag icon="minus">{t('review.panel.removedByProposal')}</Flag>
        )}
        {rejectedCreation && (
          <Flag icon="close">{t(reviewKey(merge, 'panel.creationRejected'))}</Flag>
        )}
        {change.kind !== 'update' && <WholeDecision change={change} />}
      </div>
      <p class="annotation-summary">{annotationSummary(project, annotation)}</p>
      {onShowCurrent && (
        <Button size="sm" class="button-link" onClick={onShowCurrent}>
          {t(reviewKey(merge, 'panel.seeBefore'))}
        </Button>
      )}
    </div>
  );
}

/**
 * The change a merge brought in with no conflict for this field, when the proposal has none there (decisions 89 and
 * 91: a new or removed entity has no field mark).
 */
function incomingChangeOf(
  args: Pick<ReviewExtensionArgs, 'index' | 'incoming'>,
  entityId: string,
  field: string,
): Change | null {
  const own = args.index.entities.get(entityId);
  if (own?.whole || own?.fields.has(field)) return null;
  const e = args.incoming.entities.get(entityId);
  return e && !e.whole ? (e.fields.get(field) ?? null) : null;
}

type Indexes = Pick<ReviewExtensionArgs, 'index' | 'incoming'>;

/** The entity in each side of the review (proposal and what a merge brought in). */
function sidesOf({ index, incoming }: Indexes, entityId: string) {
  return [index, incoming].flatMap((i) => i.entities.get(entityId) ?? []);
}

/** The entity has a change: a field, or its creation or removal. */
function isChanged(args: Indexes, entityId: string): boolean {
  return sidesOf(args, entityId).some((e) => e.whole !== null || e.fields.size > 0);
}

/** A subfield of a changed object is unchanged when both sides hold the same value there. */
function sameSubfield(e: EntityChanges, field: string): boolean {
  const sub = subfieldOf(field);
  const c = sub && e.fields.get(sub.top);
  return !c || jsonEqual(getIn(c.from, sub.rest), getIn(c.to, sub.rest));
}

/** The field's own change: its own, or the type swap, which carries the values and the pairs. */
function holdsChange(e: EntityChanges, field: string): boolean {
  if (e.fields.has(field) || !sameSubfield(e, field)) return true;
  return (
    e.fields.has('type') &&
    (field.startsWith(VALUES_FIELD_PREFIX) || field.startsWith(ENTRIES_FIELD_PREFIX))
  );
}

/** The field has no change and its entity is neither new nor removed (decision 93). */
function isUnchanged(args: Indexes, entityId: string, field: string): boolean {
  return !sidesOf(args, entityId).some((e) => e.whole !== null || holdsChange(e, field));
}

/** The marking's fields each Details section shows; a section with none of them changed leaves. */
const SECTION_FIELDS: Partial<Record<DetailsSection['kind'], readonly string[]>> = {
  marking: ['name', 'floating', 'decorative', 'position', 'rect', 'space'],
  materializedMarking: ['name', 'floating', 'decorative', 'position', 'rect', 'space'],
  anchor: ['anchor'],
  materializedAnchor: ['anchor'],
  childLayout: ['align', 'justify', 'weight', 'weightFill', 'span'],
  image: [
    'name',
    'file',
    'size',
    'background',
    'drawingMode',
    'direction',
    'classes',
    'density',
    'markingColor',
  ],
  variants: ['variantGroup'],
  // No change is ever shown in these: an arrow has no field changes, and the other two draw the project as it is.
  arrow: [],
  perspectives: [],
  design: [],
};

/** An arrow of the item was created or removed. */
function hasArrowChange(args: ReviewExtensionArgs): boolean {
  return [args.project, args.current].some((p) =>
    arrowLinksOf(p, args.id).some((l) => isChanged(args, l.arrow.id)),
  );
}

/** An annotation of the item, or one that leaves it, has a change. */
function hasAnnotationChange(args: ReviewExtensionArgs): boolean {
  return [args.index, args.incoming].some(
    (i) =>
      (i.annotationsOf.get(args.id)?.length ?? 0) +
        (i.leaving.get(args.id)?.length ?? 0) >
      0,
  );
}

function sectionChanged(args: ReviewExtensionArgs, section: DetailsSection): boolean {
  if (section.kind === 'annotations') return hasAnnotationChange(args);
  if (section.kind === 'annotation') return isChanged(args, section.id);
  if (section.kind === 'arrowLinks') return hasArrowChange(args);
  const fields = SECTION_FIELDS[section.kind];
  return !fields || fields.some((f) => !isUnchanged(args, args.id, f));
}

/** The data rows of a level that are new, leave or changed (decision 39 of #5789); section rows are not rows. */
function rowCounts(
  from: readonly TableRow[],
  to: readonly TableRow[],
  added: ReadonlySet<string>,
): TableRowCounts {
  const dataRows = (rows: readonly TableRow[]) => {
    const data = new Map<string, TableRow>();
    for (const row of rows) {
      const section: boolean = isSectionRow(row);
      if (!section) data.set(row._id, row);
    }
    return data;
  };
  const before = dataRows(from);
  const after = dataRows(to);
  const stayed = [...after].filter(([id]) => before.has(id));
  return {
    added: [...after.keys()].filter((id) => added.has(id)).length,
    removed: before.size - stayed.length,
    changed: stayed.filter(([id, row]) => !jsonEqual(before.get(id), row)).length,
  };
}

/** The Details extension for the item shown in the review. */
export function reviewExtension(args: ReviewExtensionArgs): DetailsExtension {
  const { index, project, current } = args;
  const shownIndex = projectIndex(project);
  const currentIndex = projectIndex(current);
  const byLayer = changesByLayer(args);

  // Struck through only while the removal holds: once rejected, the entity stays (a computed,
  // so the panel does not redo on every decision, only when this one flips).
  const wholeOf = index.entities.get(args.id)?.whole ?? null;
  const removalRejected = computed(
    () =>
      wholeOf !== null &&
      args.proposal.value?.decisions[wholeOf.id]?.state === 'rejected',
  );

  const below = (entityId: string, field: string) => {
    const incoming = incomingChangeOf(args, entityId, field);
    if (incoming) {
      return flagIsInline(incoming.entity, field) ? null : (
        <IncomingBelow change={incoming} field={field} />
      );
    }
    const e = index.entities.get(entityId);
    const c = e?.fields.get(field);
    if (!c) return e ? changedSubfieldMarker(e, field) : null;
    return e?.whole ? null : <FieldChangeBelow change={c} field={field} />;
  };

  /** The field's change when it is a conflict of a merge. */
  const conflictOf = (entityId: string, field: string): Change | null => {
    const e = index.entities.get(entityId);
    const c = e && !e.whole ? e.fields.get(field) : undefined;
    return c && args.mergeConflicts.value.has(c.id) ? c : null;
  };

  const value = (entityId: string, field: string) => {
    const c = conflictOf(entityId, field);
    if (c) return <MergeValue change={c} />;
    const incoming = incomingChangeOf(args, entityId, field);
    return incoming ? <IncomingValue change={incoming} /> : null;
  };

  const row = (entityId: string, field: string) => {
    const incoming = incomingChangeOf(args, entityId, field);
    if (incoming) {
      return flagIsInline(incoming.entity, field) ? (
        <IncomingRow change={incoming} field={field} />
      ) : null;
    }
    const c = conflictOf(entityId, field);
    return c && flagIsInline(c.entity, field) ? (
      <FieldChangeRow change={c} field={field} />
    ) : null;
  };

  const mark = (entityId: string, field: string) => {
    const incoming = incomingChangeOf(args, entityId, field);
    if (incoming) return <IncomingFlag change={incoming} field={field} />;
    const e = index.entities.get(entityId);
    if (!e) return null;
    if (field === '') {
      return e.whole ? <ChangeMark change={e.whole} field="" part={false} /> : null;
    }
    const sub = subfieldOf(field);
    // A new or removed item shows no mark per field: one badge in its header (D5).
    if (e.whole) return null;
    if (sub) return changedSubfieldMark(e, field, sub);
    const c = e.fields.get(field);
    return c ? (
      <FieldChangeFlag
        change={c}
        field={field}
        inline={flagIsInline(e.entity, field) && !conflictOf(entityId, field)}
      />
    ) : null;
  };

  const unchanged = (entityId: string, field: string): boolean =>
    isUnchanged(args, entityId, field);

  const sectionSummary = (section: DetailsSection): string | null => {
    let count = 0;
    let allNew = false;
    switch (section.kind) {
      case 'marking':
      case 'image': {
        if (section.kind !== args.kind) return null;
        const e = index.entities.get(args.id);
        count = entityCount(e);
        allNew = e?.whole?.kind === 'create';
        break;
      }
      case 'others':
        count = otherChangeIds(index, args.kind, args.id).length;
        break;
      case 'images':
        return null;
      case 'annotations':
        if (args.kind !== 'marking') return null;
        count = [...byLayer.values()].reduce((n, list) => n + list.length, 0);
        break;
      case 'layer':
        count = byLayer.get(section.id)?.length ?? 0;
        break;
      case 'annotation': {
        const e = index.entities.get(section.id);
        count = entityCount(e);
        allNew = e?.whole?.kind === 'create';
        break;
      }
    }
    if (count === 0) return null;
    return allNew ? t('review.panel.allNew') : t('review.panel.changes', { count });
  };

  // Rejected annotation creations are not in the Proposed view: they come back as a card in
  // the place where they would go, with the decision there (otherwise the rejection could not
  // be undone in the panel). A text key: the panel only redoes when this set changes, not on
  // every decision.
  const rejectedCreations = computed(() => {
    const decisions = args.proposal.value?.decisions;
    if (!decisions || reviewSide(args.view) !== 'proposed') return '';
    return (index.annotationsOf.get(args.id) ?? [])
      .filter((c) => c.kind === 'create' && decisions[c.id]?.state === 'rejected')
      .map((c) => c.id)
      .join(',');
  });

  const removedAnnotations = (
    markingId: string,
    layerId: string,
  ): RemovedAnnotation[] => {
    const result: RemovedAnnotation[] = [];
    const rejected = new Set(
      rejectedCreations.value.split(',').filter((id) => id !== ''),
    );
    if (rejected.size > 0) {
      const full = args.full();
      const fullIndex = full ? projectIndex(full) : null;
      for (const c of index.annotationsOf.get(markingId) ?? []) {
        if (!rejected.has(c.id)) continue;
        const a = fullIndex?.annotations.get(c.entityId);
        if (!full || !a || a.layerId !== layerId) continue;
        if (shownIndex.annotations.has(a.id)) continue;
        const position = annotationsOf(full, markingId, layerId).findIndex(
          (x) => x.id === a.id,
        );
        result.push({
          id: `rejected:${a.id}`,
          index: Math.max(0, position),
          node: (
            <RemovedAnnotationCard
              project={full}
              annotation={a}
              change={c}
              onShowCurrent={null}
            />
          ),
        });
      }
    }
    for (const c of index.leaving.get(markingId) ?? []) {
      const a = currentIndex.annotations.get(c.entityId);
      if (!a || a.layerId !== layerId || a.markingId !== markingId) continue;
      // Still on the shown marking (Current view, or the rejected removal).
      if (shownIndex.annotations.get(a.id)?.markingId === markingId) continue;
      const position = annotationsOf(current, markingId, layerId).findIndex(
        (x) => x.id === a.id,
      );
      result.push({
        id: `removed:${a.id}`,
        index: Math.max(0, position),
        node: (
          <RemovedAnnotationCard
            project={current}
            annotation={a}
            change={c}
            onShowCurrent={args.onShowCurrent}
          />
        ),
      });
    }
    return result.sort((a, b) => a.index - b.index);
  };

  const removedLayers = (markingId: string): Layer[] =>
    current.layers.filter(
      (layer) =>
        !shownIndex.layers.has(layer.id) &&
        removedAnnotations(markingId, layer.id).length > 0,
    );

  const removedEntries = (annotationId: string): RemovedEntry[] => {
    const e = index.entities.get(annotationId);
    if (!e) return [];
    const before = currentIndex.annotations.get(annotationId);
    const shown = shownIndex.annotations.get(annotationId);
    if (!before || !shown || shown.type !== null) return [];
    const result: RemovedEntry[] = [];
    for (const [field, c] of e.fields) {
      if (!field.startsWith(ENTRIES_FIELD_PREFIX) || c.to !== null) continue;
      const entryId = field.slice(ENTRIES_FIELD_PREFIX.length);
      if (shown.entries.some((x) => x.id === entryId)) continue;
      const position = before.entries.findIndex((x) => x.id === entryId);
      const entry =
        before.entries[position] ??
        (isRecord(c.from)
          ? {
              id: entryId,
              key: typeof c.from.key === 'string' ? c.from.key : '',
              value: typeof c.from.value === 'string' ? c.from.value : '',
            }
          : null);
      if (entry) {
        result.push({ entry, index: position < 0 ? before.entries.length : position });
      }
    }
    return result.sort((a, b) => a.index - b.index);
  };

  const tableRows = (
    annotationId: string,
    key: string,
    parent?: RowParent,
  ): TableRowsExtra | null => {
    const c = index.entities
      .get(annotationId)
      ?.fields.get(`${VALUES_FIELD_PREFIX}${key}`);
    if (!c) return null;
    // The rows of a level: the field's own, or the sub-table `parent.column` of the row `parent.rowId` (anywhere in the tree).
    const level = (value: JsonValue): JsonValue => {
      if (!parent) return value;
      // The column is a dotted path when an object is in between (`price.tiers`).
      const row = findTableRow(value, null, parent.rowId)?.row;
      return (row && getIn(row, toPath(parent.column))) ?? null;
    };
    const ids = (value: JsonValue, whole: boolean) =>
      new Set(
        whole
          ? walkTableTree(value, null).map((r) => r.row._id)
          : Array.isArray(value)
            ? value.flatMap((row) =>
                isRecord(row) && typeof row._id === 'string' ? [row._id] : [],
              )
            : [],
      );
    // A row is new when it is in no level of the earlier tree; one leaves a level when it is no longer in it.
    const treeBefore = ids(c.from, true);
    const added = new Set([...ids(c.to, true)].filter((id) => !treeBefore.has(id)));
    const fromRows = rowsOf(level(c.from));
    const toRows = rowsOf(level(c.to));
    const from = ids(level(c.from), false);
    const to = ids(level(c.to), false);
    const removed = [...from].filter((id) => !to.has(id)).length;
    const counts = rowCounts(fromRows, toRows, added);
    const proposedSide = reviewSide(args.view) === 'proposed';
    return {
      added,
      addedLabel: t('review.panel.rowAdded'),
      changedCells: proposedSide ? changedCellsOf(fromRows, toRows) : new Map(),
      removedRows: proposedSide ? removedAfterSurvivor(fromRows, to) : [],
      note: removed > 0 ? t('review.panel.rowsRemoved', { count: removed }) : null,
      counts,
    };
  };

  return {
    mark,
    value,
    row,
    below,
    unchanged,
    changedSection: (section) => sectionChanged(args, section),
    filterable: changedFieldIds([args.index, args.incoming], args.id).length > 0,
    // The decision card and the flags live in the summary above the form (`ReviewSummary`); an item the proposal
    // does not touch has no summary, so its "Only changed" and "Show values" for incoming fields go here.
    header: (entityId) =>
      entityId === args.id && !args.hasNode ? <ChangedControls id={entityId} /> : null,
    decision: (entityId) => {
      const whole = index.entities.get(entityId)?.whole;
      return whole && whole.entity === 'annotation' ? (
        <WholeDecision change={whole} />
      ) : null;
    },
    others: (entityId) => {
      if (entityId !== args.id) return null;
      const ids = otherChangeIds(index, args.kind, args.id);
      return ids.length > 0 ? <OtherChangesSection ids={ids} /> : null;
    },
    identity: (entityId) => {
      if (entityId !== args.id || !args.hasNode) return null;
      return {
        flags: null,
        struck: wholeOf?.kind === 'remove' && !removalRejected.value,
      };
    },
    sectionSummary,
    removedAnnotations,
    removedLayers,
    removedEntries,
    tableRows,
    annotationPage: {
      first: PAGE_FIRST,
      step: PAGE_STEP,
      label: (count) => t('review.panel.showMore', { count }),
      reveal: args.reveal,
    },
    // Read at render time: the panel's `useMemo` does not depend on the language.
    get markColumn() {
      return t('review.mark.column');
    },
  };
}

/**
 * Sections to open and to collapse when showing the item (HANDOFF-REVIEW-DETAILS 5.2): they
 * open the item section, the Annotations, the layers and the annotations with changes; a layer
 * with more than `BIG_LAYER` annotations starts collapsed and its annotations show only the
 * header.
 */
export function sectionsFor(
  args: Pick<ReviewExtensionArgs, 'kind' | 'id' | 'project' | 'current' | 'index'>,
): { readonly open: DetailsSection[]; readonly close: DetailsSection[] } {
  const open: DetailsSection[] = [];
  const close: DetailsSection[] = [];
  const { index, project, kind, id } = args;
  if (entityCount(index.entities.get(id)) > 0) open.push({ kind });
  if (kind !== 'marking') return { open, close };
  const byLayer = changesByLayer(args);
  const leavingCount = (index.leaving.get(id) ?? []).length;
  if (byLayer.size > 0 || leavingCount > 0) open.push({ kind: 'annotations' });
  for (const [layerId, list] of byLayer) {
    const all = annotationsOf(project, id, layerId);
    if (all.length > BIG_LAYER) {
      close.push({ kind: 'layer', id: layerId });
      for (const a of all) close.push({ kind: 'annotation', id: a.id });
      continue;
    }
    open.push({ kind: 'layer', id: layerId });
    for (const c of list) open.push({ kind: 'annotation', id: c.entityId });
  }
  for (const c of index.leaving.get(id) ?? []) {
    const layer = changeLayerId(c, args.current);
    if (layer !== null) open.push({ kind: 'layer', id: layer });
  }
  return { open, close };
}

/** A field with no row below its control (entries, the annotation's header fields): the panel opens inline. */
function flagIsInline(entity: string, field: string): boolean {
  if (field.startsWith(ENTRIES_FIELD_PREFIX)) return true;
  return (
    entity === 'annotation' &&
    !field.startsWith(VALUES_FIELD_PREFIX) &&
    field !== 'parentAnnotationId' &&
    field !== 'parentRole' &&
    // The style has its own row (`StyleField`), which draws `below`.
    field !== 'style'
  );
}
