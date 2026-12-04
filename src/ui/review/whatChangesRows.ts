import { t } from '../../i18n';
import {
  ENTRIES_FIELD_PREFIX,
  VALUES_FIELD_PREFIX,
  changeLayerId,
  findSpecType,
  isRecord,
  projectIndex,
  typeOfAnnotation,
  type Change,
  type Project,
} from '../../model';
import type { ChangeSituation, FieldChangeIndex } from '../../store/derived';
import {
  changeTitle,
  entityFieldLabel,
  entityName,
  valueFieldLabel,
  valueParts,
  type ReviewNames,
  type ValuePart,
} from './changeText';
import { isMergeProposal } from './mergeText';
import { PANEL_FIELDS } from './reviewExtension';

// The rows of "What changes" in the Details of an item (decision 8 of stage #3206, RV5): every
// change of the item, in groups: the item's own changes, one group per annotation (type and layer)
// and "Other changes". Pure: labels and values come from `changeText.ts`; the decisions and notes
// belong to the components.

/** The three values of a row of a merge proposal (stage #3231, decision 20). */
export interface MergeValues {
  /** The common ancestor's value (`from`). */
  readonly base: readonly ValuePart[];
  /** Ours: the current value, as the popover reads it. */
  readonly ours: readonly ValuePart[];
  /** Theirs (`to`). */
  readonly theirs: readonly ValuePart[];
}

/** One change as a row: the old value (struck) and the new one, side by side. */
export interface WhatChangesRow {
  readonly id: string;
  readonly change: Change;
  readonly label: string;
  /** The value before; `null` on a creation (nothing to strike). */
  readonly old: readonly ValuePart[] | null;
  /** The value after; `null` on a removal. */
  readonly new: readonly ValuePart[] | null;
  /** Base, Ours and Theirs on a merge proposal; `null` on any other. */
  readonly merge: MergeValues | null;
}

export interface WhatChangesGroup {
  /** Stable key: `item`, `annotation:<id>` or `others`. */
  readonly key: string;
  readonly kind: 'item' | 'annotation' | 'others';
  readonly title: string;
  readonly rows: readonly WhatChangesRow[];
}

/** The label of a field change ("Name", "Position", the typed field's name). */
function rowLabel(names: ReviewNames, c: Change): string {
  if (c.kind !== 'update' || c.field === null) return changeTitle(names, c);
  if (c.field.startsWith(VALUES_FIELD_PREFIX)) {
    return valueFieldLabel(names, c, c.field.slice(VALUES_FIELD_PREFIX.length));
  }
  if (c.field.startsWith(ENTRIES_FIELD_PREFIX)) {
    const entry = [c.to, c.from].find(isRecord);
    return typeof entry?.key === 'string' ? entry.key : t('review.field.entry');
  }
  return entityFieldLabel(c.entity, c.field);
}

/** Base, Ours and Theirs of a change; a value that does not exist reads "(doesn't exist)". */
function mergeValues(
  names: ReviewNames,
  c: Change,
  situation: ChangeSituation | undefined,
): MergeValues {
  const missing = (): readonly ValuePart[] => [{ text: t('review.pop.notThere') }];
  const base = c.kind === 'create' ? missing() : valueParts(names, c, c.from, c.to);
  const theirs = c.kind === 'remove' ? missing() : valueParts(names, c, c.to, c.from);
  let ours: readonly ValuePart[];
  if (situation?.current !== undefined) {
    ours = valueParts(names, c, situation.current, c.to);
  } else {
    // Without a situation ours is the base, but a creation has no ours to speak of.
    ours = c.kind === 'create' ? missing() : base;
  }
  return { base, ours, theirs };
}

/** A change as a row: a creation shows only the new value, a removal only the old one. */
export function whatChangesRow(
  names: ReviewNames,
  c: Change,
  situation?: ChangeSituation,
): WhatChangesRow {
  const label = rowLabel(names, c);
  const merge = isMergeProposal(names.proposal) ? mergeValues(names, c, situation) : null;
  if (c.kind === 'create') {
    return {
      id: c.id,
      change: c,
      label,
      old: null,
      new: valueParts(names, c, c.to),
      merge,
    };
  }
  if (c.kind === 'remove') {
    return {
      id: c.id,
      change: c,
      label,
      old: valueParts(names, c, c.from),
      new: null,
      merge,
    };
  }
  return {
    id: c.id,
    change: c,
    label,
    old: valueParts(names, c, c.from, c.to),
    new: valueParts(names, c, c.to, c.from),
    merge,
  };
}

/** The annotation type reference stored in a change's value, when there is one. */
function storedTypeRef(c: Change): { specId: string; typeId: string } | null {
  const record = [c.to, c.from].find(isRecord);
  const type = record?.type;
  if (!isRecord(type)) return null;
  const { specId, typeId } = type;
  return typeof specId === 'string' && typeof typeId === 'string'
    ? { specId, typeId }
    : null;
}

/** The type name of the changed annotation, or "free" when it has none. */
function annotationTypeName(names: ReviewNames, project: Project, c: Change): string {
  const found =
    projectIndex(project).annotations.get(c.entityId) ??
    projectIndex(names.current).annotations.get(c.entityId);
  const ref = found?.type ?? storedTypeRef(c);
  const spec = ref ? findSpecType(project, ref) : null;
  return spec?.type.name ?? t('review.value.free');
}

/** The name of the layer the annotation sits in, when it has one. */
function annotationLayerName(names: ReviewNames, project: Project, c: Change) {
  const layerId = changeLayerId(c, names.current) ?? changeLayerId(c, project);
  if (layerId === null) return null;
  const layer =
    projectIndex(project).layers.get(layerId) ??
    projectIndex(names.current).layers.get(layerId);
  return layer?.name ?? null;
}

/** "Type · Layer" of an annotation's group. */
function annotationTitle(names: ReviewNames, c: Change): string {
  const project = names.preview ?? names.current;
  const typeName = annotationTypeName(names, project, c);
  const layer = annotationLayerName(names, project, c);
  return layer ? `${typeName} · ${layer}` : typeName;
}

interface WhatChangesArgs {
  readonly names: ReviewNames;
  readonly index: FieldChangeIndex;
  readonly kind: 'marking' | 'image';
  readonly id: string;
  /** What each change is in the current project: ours, on a merge proposal. */
  readonly situation?: ReadonlyMap<string, ChangeSituation>;
}

/** The item's changes: the creation or removal first, then the fields. */
function itemChanges(args: WhatChangesArgs): { own: Change[]; others: Change[] } {
  const e = args.index.entities.get(args.id);
  const own: Change[] = [];
  const others: Change[] = [];
  if (!e) return { own, others };
  if (e.whole) own.push(e.whole);
  // An arrow has no "Other changes": all its fields are its own.
  const panel = e.entity === 'arrow' ? null : PANEL_FIELDS[args.kind];
  for (const [field, c] of e.fields) {
    (panel === null || panel.has(field) ? own : others).push(c);
  }
  return { own, others };
}

/** The annotation changes of the item, grouped by annotation in proposal order. */
function annotationGroups(args: WhatChangesArgs): WhatChangesGroup[] {
  if (args.kind !== 'marking') return [];
  const byAnnotation = new Map<string, Change[]>();
  for (const c of args.index.annotationsOf.get(args.id) ?? []) {
    const list = byAnnotation.get(c.entityId);
    if (list) list.push(c);
    else byAnnotation.set(c.entityId, [c]);
  }
  const groups: WhatChangesGroup[] = [];
  for (const [id, changes] of byAnnotation) {
    const first = changes[0];
    if (!first) continue;
    groups.push({
      key: `annotation:${id}`,
      kind: 'annotation',
      title: annotationTitle(args.names, first),
      // A creation or removal first, then the fields.
      rows: [...changes]
        .sort((a, b) => Number(b.kind !== 'update') - Number(a.kind !== 'update'))
        .map((c) => whatChangesRow(args.names, c, args.situation?.get(c.id))),
    });
  }
  return groups;
}

/** The groups of "What changes" for an item: the item, one per annotation, "Other changes". */
export function whatChangesGroups(args: WhatChangesArgs): WhatChangesGroup[] {
  const { own, others } = itemChanges(args);
  const groups: WhatChangesGroup[] = [];
  if (own.length > 0) {
    groups.push({
      key: 'item',
      kind: 'item',
      title: entityName(args.names, args.id) ?? '',
      rows: own.map((c) => whatChangesRow(args.names, c, args.situation?.get(c.id))),
    });
  }
  groups.push(...annotationGroups(args));
  if (others.length > 0) {
    groups.push({
      key: 'others',
      kind: 'others',
      title: t('review.panel.otherChanges'),
      rows: others.map((c) => whatChangesRow(args.names, c, args.situation?.get(c.id))),
    });
  }
  return groups;
}

/** N of "What changes (N)": the rows of every group. */
export function whatChangesCount(groups: readonly WhatChangesGroup[]): number {
  return groups.reduce((n, g) => n + g.rows.length, 0);
}

/** The group and row of a change (to open and focus it), or `null`. */
export function whatChangesLocate(
  groups: readonly WhatChangesGroup[],
  changeId: string,
): { group: string; row: number } | null {
  for (const g of groups) {
    const row = g.rows.findIndex((r) => r.id === changeId);
    if (row >= 0) return { group: g.key, row };
  }
  return null;
}

/**
 * N of "Show all fields (N)": the field rows of the read-only form: Name and Position and size
 * for a marking; Name, File and Marking color for a container; Name, From, To and Style for an
 * arrow; plus, for each annotation of the marking, its type's fields (typed) or its pairs (free).
 */
export function formFieldCount(
  project: Project,
  kind: 'marking' | 'image',
  id: string,
  arrow: boolean,
): number {
  if (arrow) return 4;
  if (kind === 'image') return 3;
  let n = 2;
  for (const a of projectIndex(project).annotationsByMarking.get(id) ?? []) {
    n += a.type
      ? (typeOfAnnotation(project, a)?.type.fields.length ?? 0)
      : a.entries.length;
  }
  return n;
}
