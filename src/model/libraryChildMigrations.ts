import { MIN_STORED_MARKING_SIZE } from './geometry';
import { derivedId } from './derivedId';
import {
  isNothingToLose,
  isOfType,
  lossBase,
  matchesWhen,
  type MigrationLoss,
  type StepCounts,
} from './libraryMigrations';
import { consumedKeys, type ChildStep } from './specMigrationChecks';
import { projectIndex } from './projectIndex';
import { isRecord, parseRefValue } from './refs';
import type { Spec, SpecAnnotationType, SpecMigrationStep } from './spec';
import { findSpecType, projectLayerFor } from './specLookup';
import { isLinkedField } from './specStyles';
import { isEmptyStored, styleOf } from './styleResolve';
import type {
  Annotation,
  JsonValue,
  Layer,
  Marking,
  Project,
  TypedValues,
} from './types';

// The migration steps that create markings (delivery #5493, A1, decisions 12 to 14; `SPEC_CHILD_MARKINGS_FORMAT_VERSION`):
//
// - `rows-to-children`: each data row of the table `field` of a parent annotation becomes one child marking of
//   `childType` (with its annotation in the project layer of that type), in row order, after the slot's existing
//   children. The row's cells land on the keys `columns` maps; `parentFields` are copied into every child. The table and
//   the `parentFields` leave the parent. A non-empty cell of a column that is not mapped is a `removed-field` loss
//   with the row's `_id`; the `parentFields` of a parent with no row to carry them are a loss too. A `ref` to a row of
//   the table (`{ annotationId, key, rowId }`) is rewritten to the child annotation.
// - `fields-to-children`: the same for groups of parent fields: each group with a non-empty field becomes one child.
// - `fields-to-anchor`: a new marking of `childType` takes the source marking's parent, slot and place among its
//   siblings, with the listed fields moved to it; the source marking leaves its parent (loose in its space) and is
//   anchored to the new one.
//
// A new marking is a materialized one: `parentId` and `slot` are stored (the slot only when the parent's type declares
// more than one, or none: a single slot is never stored), the space and page are the parent's, the rectangle is a
// provisional one at the parent's corner (the layout places it, `layoutAfterOperation`) and `needsReview` is false.
// Its annotation holds only the mapped values: what the new type still needs becomes a pending item.
// A value that a type style gives a linked field counts as the annotation's (`effectiveValues`). The ids of what a
// step creates come from what they are made of (`derivedId`): the same upgrade of the same project (a restore of an
// older commit raises it again) gives the same markings.
// Pure and free of browser APIs (reused by the MCP).

export type { ChildStep };

/** A marking a step created and where it sits, for what runs after the migration (the nature pass keeps it). */
export interface CreatedMarking {
  readonly id: string;
  readonly parentId: string | null;
  readonly slot?: string;
}

export interface ChildStepResult {
  readonly project: Project;
  readonly counts: StepCounts;
  readonly created: readonly CreatedMarking[];
}

// ---------------------------------------------------------------------------
// Pieces

function typeOf(next: Spec, typeId: string): SpecAnnotationType | undefined {
  for (const layer of next.layers) {
    const found = layer.annotationTypes.find((t) => t.id === typeId);
    if (found) return found;
  }
  return undefined;
}

/** The name `typeId` has in the version the project goes to: the later steps of the chain can rename it. */
export function finalTypeId(later: readonly SpecMigrationStep[], typeId: string): string {
  return later.reduce(
    (id, s) => (s.op === 'rename-type' && s.from === id ? s.to : id),
    typeId,
  );
}

/** The slot to store: the step's, unless the parent's type declares exactly one slot (a single slot is never stored). */
function slotToStore(
  next: Spec,
  step: ChildStep,
  later: readonly SpecMigrationStep[],
): string | undefined {
  if (step.op === 'fields-to-anchor') return undefined;
  const parent = typeOf(next, finalTypeId(later, step.type));
  return parent?.slots?.length === 1 ? undefined : step.slot;
}

/** The project layer that holds `typeId`, made when the new version brings its layer (it is added after the steps). */
function layerForType(
  p: Project,
  next: Spec,
  typeId: string,
): { project: Project; layer: Layer } | null {
  const specLayer = next.layers.find((l) =>
    l.annotationTypes.some((t) => t.id === typeId),
  );
  if (!specLayer) return null;
  const found = projectLayerFor(p, next.id, specLayer.id);
  if (found) return { project: p, layer: found };
  const layer: Layer = {
    id: derivedId(next.id, 'layer', specLayer.id),
    name: specLayer.name,
    color: specLayer.color.toUpperCase(),
    spec: { specId: next.id, layerId: specLayer.id },
  };
  return { project: { ...p, layers: [...p.layers, layer] }, layer };
}

/**
 * What the annotation's fields mean to a step: its stored values and, for an empty linked field, the value of the
 * style it uses. A key the applied type no longer declares under that name (an earlier step renamed it) follows the
 * style too.
 */
function effectiveValues(p: Project, a: Annotation): TypedValues {
  const style = styleOf(p, a);
  const stored = a.values ?? {};
  if (style === undefined || a.type === null) return stored;
  const fields = findSpecType(p, a.type)?.type.fields ?? [];
  const values: { [key: string]: JsonValue } = { ...stored };
  const copied = new Set(fields.filter((f) => !isLinkedField(f)).map((f) => f.key));
  for (const [key, value] of Object.entries(style.values)) {
    if (copied.has(key) || !isEmptyStored(stored[key])) continue;
    if (!isEmptyStored(value)) values[key] = value;
  }
  return values;
}

/** The values of a child: each non-empty source value under its target key. */
function mappedValues(
  source: { readonly [key: string]: JsonValue | undefined },
  map: Readonly<Record<string, string>>,
): { values: TypedValues; moved: number } {
  const values: { [key: string]: JsonValue } = {};
  let moved = 0;
  for (const [from, to] of Object.entries(map)) {
    const value = source[from];
    if (value === undefined || isNothingToLose(value)) continue;
    values[to] = value;
    moved++;
  }
  return { values, moved };
}

function without(values: TypedValues, keys: readonly string[]): TypedValues {
  const drop = new Set(keys);
  return Object.fromEntries(Object.entries(values).filter(([key]) => !drop.has(key)));
}

/** The loss of a value the step deleted, or none when it was empty. */
function lossOf(
  a: Annotation,
  typeId: string,
  field: string,
  value: JsonValue | undefined,
  rowId?: string,
): MigrationLoss[] {
  if (value === undefined || isNothingToLose(value)) return [];
  return [
    {
      reason: 'removed-field',
      ...lossBase(a, typeId),
      field,
      ...(rowId === undefined ? {} : { rowId }),
      value,
    },
  ];
}

function newChildMarking(parent: Marking, id: string, slot: string | undefined): Marking {
  return {
    id,
    containerId: parent.containerId,
    parentId: parent.id,
    ...(slot === undefined ? {} : { slot }),
    pageId: parent.pageId,
    name: null,
    rect: {
      x: parent.rect.x,
      y: parent.rect.y,
      width: MIN_STORED_MARKING_SIZE,
      height: MIN_STORED_MARKING_SIZE,
    },
    needsReview: false,
    locked: false,
    floating: false,
    decorative: false,
    source: null,
  };
}

function childAnnotation(
  step: ChildStep,
  next: Spec,
  layerId: string,
  ids: { readonly annotation: string; readonly marking: string },
  values: TypedValues,
): Annotation {
  return {
    id: ids.annotation,
    markingId: ids.marking,
    layerId,
    name: null,
    parentAnnotationId: null,
    parentRole: null,
    type: { specId: next.id, typeId: step.childType },
    values,
    entries: [],
  };
}

// ---------------------------------------------------------------------------
// The state a step builds up

interface Build {
  project: Project;
  /** Markings to add at the end of the list, in creation order. */
  readonly appended: Marking[];
  /** Annotations to add, in creation order. */
  readonly annotations: Annotation[];
  readonly created: CreatedMarking[];
  readonly losses: MigrationLoss[];
  /** Annotation id of the parent + table key + row id → the child annotation the row became. */
  readonly rows: Map<string, string>;
  /** Parent annotations changed (id → the values they keep). */
  readonly kept: Map<string, TypedValues>;
  moved: number;
}

const rowKey = (annotationId: string, key: string, rowId: string): string =>
  `${annotationId}\u0000${key}\u0000${rowId}`;

interface Context {
  readonly next: Spec;
  readonly step: ChildStep;
  readonly layerId: string;
  readonly slot: string | undefined;
  readonly build: Build;
}

/** The ids of a new marking and of its annotation, from what they are made of. */
function childIds(
  step: ChildStep,
  annotationId: string,
  part: string,
): { marking: string; annotation: string } {
  const seed = [annotationId, step.type, step.childType, part] as const;
  return {
    marking: derivedId('marking', ...seed),
    annotation: derivedId('annotation', ...seed),
  };
}

/** Adds a child of `parent` carrying `values`; the id of its annotation. */
function addChild(
  ctx: Context,
  parent: Marking,
  values: TypedValues,
  ids: { readonly marking: string; readonly annotation: string },
): string {
  const { build, step, next } = ctx;
  build.appended.push(newChildMarking(parent, ids.marking, ctx.slot));
  build.annotations.push(childAnnotation(step, next, ctx.layerId, ids, values));
  build.created.push({
    id: ids.marking,
    parentId: parent.id,
    ...(ctx.slot === undefined ? {} : { slot: ctx.slot }),
  });
  return ids.annotation;
}

/** The data rows of the table value (a section row has no data: it is not a row of the table that becomes a child). */
function dataRows(value: JsonValue | undefined): Record<string, JsonValue>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is Record<string, JsonValue> => isRecord(row) && !('_section' in row),
  );
}

/** The section rows of the table: their title has no child to go to, so the step reports it as a loss. */
function sectionRows(value: JsonValue | undefined): Record<string, JsonValue>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is Record<string, JsonValue> =>
      isRecord(row) && '_section' in row && typeof row._id === 'string',
  );
}

/** The cells of a row that no column mapped, as losses (the `_id` is the row's, not a cell). */
function unmappedCells(
  a: Annotation,
  ctx: Context,
  row: Record<string, JsonValue>,
  step: Extract<ChildStep, { op: 'rows-to-children' }>,
): MigrationLoss[] {
  const rowId = typeof row._id === 'string' ? row._id : undefined;
  return Object.entries(row).flatMap(([column, value]) =>
    column === '_id' || column in step.columns
      ? []
      : lossOf(a, step.type, `${step.field}.${column}`, value, rowId),
  );
}

function rowsToChildren(
  a: Annotation,
  parent: Marking,
  ctx: Context,
  step: Extract<ChildStep, { op: 'rows-to-children' }>,
): void {
  const { build } = ctx;
  const values = effectiveValues(build.project, a);
  const rows = dataRows(values[step.field]);
  const parentFields = step.parentFields ?? {};
  for (const row of sectionRows(values[step.field])) {
    build.losses.push(
      ...lossOf(a, step.type, `${step.field}._section`, row._section, row._id as string),
    );
  }
  rows.forEach((row, at) => {
    const cells = mappedValues(row, step.columns);
    const inherited = mappedValues(values, parentFields);
    build.moved += cells.moved;
    const part = `${step.field}/${typeof row._id === 'string' ? row._id : at}`;
    const id = addChild(
      ctx,
      parent,
      { ...inherited.values, ...cells.values },
      childIds(step, a.id, part),
    );
    if (typeof row._id === 'string')
      build.rows.set(rowKey(a.id, step.field, row._id), id);
    build.losses.push(...unmappedCells(a, ctx, row, step));
  });
  if (rows.length === 0) {
    for (const key of Object.keys(parentFields)) {
      build.losses.push(...lossOf(a, step.type, key, values[key]));
    }
  }
  build.kept.set(a.id, without(a.values ?? {}, consumedKeys(step)));
}

function fieldsToChildren(
  a: Annotation,
  parent: Marking,
  ctx: Context,
  step: Extract<ChildStep, { op: 'fields-to-children' }>,
): void {
  const values = effectiveValues(ctx.build.project, a);
  step.groups.forEach((group, at) => {
    const { values: carried, moved } = mappedValues(values, group);
    if (moved === 0) return;
    ctx.build.moved += moved;
    const part = `${Object.keys(group).join('+')}/${at}`;
    addChild(ctx, parent, carried, childIds(step, a.id, part));
  });
  ctx.build.kept.set(a.id, without(a.values ?? {}, consumedKeys(step)));
}

// ---------------------------------------------------------------------------
// The step over the project

/** The annotations the step reads: those of its type with values, whose marking draws a component, matching `when`. */
function sources(
  p: Project,
  next: Spec,
  step: ChildStep,
  later: readonly SpecMigrationStep[],
): { annotation: Annotation; marking: Marking }[] {
  const index = projectIndex(p);
  if (typeOf(next, finalTypeId(later, step.type))?.component === undefined) return [];
  const when = step.op === 'fields-to-children' ? undefined : step.when;
  return p.annotations.flatMap((a) => {
    const marking = index.markings.get(a.markingId);
    if (!a.values || !marking || !isOfType(a, next.id, step.type)) return [];
    return matchesWhen(effectiveValues(p, a), when) ? [{ annotation: a, marking }] : [];
  });
}

/** Rewrites the references to a row of a consumed table to the annotation the row became. */
function rewriteRowRefs(
  value: JsonValue,
  rows: ReadonlyMap<string, string>,
): { value: JsonValue; refs: number } {
  const ref = parseRefValue(value);
  if (ref && 'rowId' in ref) {
    const child = rows.get(rowKey(ref.annotationId, ref.key, ref.rowId));
    if (child !== undefined) return { value: { annotationId: child }, refs: 1 };
  }
  if (Array.isArray(value)) {
    let refs = 0;
    const list = value.map((item): JsonValue => {
      const inner = rewriteRowRefs(item, rows);
      refs += inner.refs;
      return inner.value;
    });
    return refs === 0 ? { value, refs } : { value: list, refs };
  }
  if (!isRecord(value)) return { value, refs: 0 };
  let refs = 0;
  const record = Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      const inner = rewriteRowRefs(item, rows);
      refs += inner.refs;
      return [key, inner.value] as const;
    }),
  );
  return refs === 0 ? { value, refs } : { value: record, refs };
}

/** Applies the kept values of the changed parents and rewrites the references that point to a consumed row. */
function finishAnnotations(
  p: Project,
  build: Build,
): { annotations: Annotation[]; refs: number } {
  let refs = 0;
  const annotations = [...p.annotations, ...build.annotations].map((a) => {
    let current = a;
    const kept = build.kept.get(a.id);
    if (kept !== undefined) current = { ...current, values: kept };
    if (build.rows.size > 0 && current.values) {
      const inner = rewriteRowRefs(current.values, build.rows);
      if (inner.refs > 0) {
        refs += inner.refs;
        current = { ...current, values: inner.value as TypedValues };
      }
    }
    return current;
  });
  return { annotations, refs };
}

function emptyBuild(project: Project): Build {
  return {
    project,
    appended: [],
    annotations: [],
    created: [],
    losses: [],
    rows: new Map(),
    kept: new Map(),
    moved: 0,
  };
}

const NOTHING: StepCounts = {
  annotations: 0,
  values: 0,
  converted: 0,
  deleted: 0,
  refs: 0,
  unlinked: 0,
  markings: 0,
  losses: [],
};

/**
 * `rows-to-children` and `fields-to-children`: the children of each source annotation's marking, and the annotations
 * the step consumed the fields of.
 */
function toChildren(
  p: Project,
  next: Spec,
  step: Extract<ChildStep, { op: 'rows-to-children' | 'fields-to-children' }>,
  later: readonly SpecMigrationStep[],
): ChildStepResult {
  const found = sources(p, next, step, later);
  if (found.length === 0) return { project: p, counts: NOTHING, created: [] };
  const target = layerForType(p, next, finalTypeId(later, step.childType));
  if (!target) return { project: p, counts: NOTHING, created: [] };
  const build = emptyBuild(target.project);
  const ctx: Context = {
    next,
    step,
    layerId: target.layer.id,
    slot: slotToStore(next, step, later),
    build,
  };
  for (const { annotation, marking } of found) {
    if (step.op === 'rows-to-children') rowsToChildren(annotation, marking, ctx, step);
    else fieldsToChildren(annotation, marking, ctx, step);
  }
  const done = finishAnnotations(build.project, build);
  return {
    project: {
      ...build.project,
      markings: [...build.project.markings, ...build.appended],
      annotations: done.annotations,
    },
    counts: {
      ...NOTHING,
      annotations: found.length,
      values: build.moved,
      refs: done.refs,
      markings: build.appended.length,
      losses: build.losses,
    },
    created: build.created,
  };
}

/** The new marking of `fields-to-anchor`: the source's space, parent, slot, place and layout, with an identity of its own. */
function placeholderFor(source: Marking, id: string): Marking {
  const { source: _source, created: _created, edited: _edited, ...rest } = source;
  void [_source, _created, _edited];
  return { ...rest, id, name: null, needsReview: false, source: null };
}

/** The source marking of `fields-to-anchor`: loose in its space and anchored to the new marking. */
function anchoredTo(
  source: Marking,
  to: string,
  step: Extract<ChildStep, { op: 'fields-to-anchor' }>,
): Marking {
  const { slot: _slot, ...rest } = source;
  void _slot;
  return {
    ...rest,
    parentId: null,
    anchor: {
      to,
      side: step.anchor.side,
      ...(step.anchor.align === undefined ? {} : { align: step.anchor.align }),
    },
  };
}

/** The place of the source marking among the siblings is the new marking's: the new one goes in just before it. */
function fieldsToAnchor(
  p: Project,
  next: Spec,
  step: Extract<ChildStep, { op: 'fields-to-anchor' }>,
  later: readonly SpecMigrationStep[],
): ChildStepResult {
  const found = sources(p, next, step, later);
  if (found.length === 0) return { project: p, counts: NOTHING, created: [] };
  const target = layerForType(p, next, finalTypeId(later, step.childType));
  if (!target) return { project: p, counts: NOTHING, created: [] };
  const created: CreatedMarking[] = [];
  const annotations: Annotation[] = [];
  const kept = new Map<string, TypedValues>();
  const replaced = new Map<string, Marking[]>();
  let moved = 0;
  for (const { annotation: a, marking } of found) {
    if (replaced.has(marking.id)) continue; // one source marking is split once, whatever it holds
    const ids = childIds(step, a.id, marking.id);
    const carried = mappedValues(effectiveValues(target.project, a), step.fields);
    moved += carried.moved;
    replaced.set(marking.id, [
      placeholderFor(marking, ids.marking),
      anchoredTo(marking, ids.marking, step),
    ]);
    annotations.push(childAnnotation(step, next, target.layer.id, ids, carried.values));
    kept.set(a.id, without(a.values ?? {}, consumedKeys(step)));
    created.push({
      id: ids.marking,
      parentId: marking.parentId,
      ...(marking.slot === undefined ? {} : { slot: marking.slot }),
    });
  }
  const markings = target.project.markings.flatMap((m) => replaced.get(m.id) ?? [m]);
  const list = target.project.annotations.map((a) => {
    const values = kept.get(a.id);
    return values === undefined ? a : { ...a, values };
  });
  return {
    project: { ...target.project, markings, annotations: [...list, ...annotations] },
    counts: {
      ...NOTHING,
      annotations: found.length,
      values: moved,
      markings: created.length,
      losses: [],
    },
    created,
  };
}

/** Runs one step that creates markings over the project (the specialization applied is still the old one). */
export function runChildStep(
  p: Project,
  next: Spec,
  step: ChildStep,
  later: readonly SpecMigrationStep[] = [],
): ChildStepResult {
  return step.op === 'fields-to-anchor'
    ? fieldsToAnchor(p, next, step, later)
    : toChildren(p, next, step, later);
}
