import { fail, ModelError } from './errors';
import { isRecord } from './isRecord';
import { memoByProject, projectIndex } from './projectIndex';
import type {
  Spec,
  SpecAnnotationType,
  SpecColumn,
  SpecField,
  SpecObjectField,
  SpecRefAccepts,
  SpecRefColumn,
} from './spec';
import { meaningValues } from './annotationValues';
import { columnAtPath, getIn, toPath } from './objectPath';
import { resolveTypeItems } from './specChildren';
import { fieldOf, getSpec, sharesTag, typeOfAnnotation } from './specLookup';
import {
  findTableRow,
  parentSteps,
  rowPathText,
  visitTableTree,
  type RowStep,
  type TableShape,
  type TreeRow,
  type TreeShape,
} from './tableTree';
import type {
  Annotation,
  Entry,
  FieldRef,
  JsonValue,
  Project,
  RefValue,
  RowRef,
  TableRow,
} from './types';

// Strong references (`ref`) between annotations. See docs/FORMAT.md, "References (`ref`)".

/** Texts used in the labels; the interface passes the translated ones. */
export interface LabelTexts {
  /** Label of a free annotation with no name. */
  readonly untitled: string;
  /** Label of a reference whose target no longer exists. */
  readonly broken: string;
}

export const DEFAULT_LABEL_TEXTS: LabelTexts = {
  untitled: 'Annotation',
  broken: '(broken reference)',
};

/** Valid rows (objects with a text `_id`) of a `table` value. */
export function tableRows(value: JsonValue | undefined): TableRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is TableRow => isRecord(row) && typeof row._id === 'string',
  );
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** Keys besides `annotationId` of each `ref` shape (the keys sorted and joined). */
const REF_SHAPES: ReadonlyMap<string, readonly ('entryId' | 'key' | 'rowId')[]> = new Map(
  [
    ['annotationId', []],
    ['annotationId,entryId', ['entryId']],
    ['annotationId,key', ['key']],
    ['annotationId,key,rowId', ['key', 'rowId']],
  ],
);

/** Interprets a value as a reference; `null` if it does not have one of the four shapes. */
export function parseRefValue(value: JsonValue | undefined): RefValue | null {
  if (!isRecord(value) || !nonEmptyString(value.annotationId)) return null;
  const extra = REF_SHAPES.get(Object.keys(value).sort().join(','));
  if (!extra) return null;
  const parsed: { [key: string]: string } = { annotationId: value.annotationId };
  for (const name of extra) {
    const part = value[name];
    if (!nonEmptyString(part)) return null;
    parsed[name] = part;
  }
  return parsed as unknown as RefValue;
}

export type ResolvedRef =
  | { readonly kind: 'annotation'; readonly annotation: Annotation }
  | { readonly kind: 'entry'; readonly annotation: Annotation; readonly entry: Entry }
  | {
      readonly kind: 'row';
      readonly annotation: Annotation;
      readonly key: string;
      readonly row: TableRow;
      /** Position among the valid rows of the row's own table (from 0). */
      readonly index: number;
      /** The top-level `table` field (or `object` that holds tables) of the type whose tree has the row; `null` if the type no longer exists. */
      readonly field: SpecField | null;
      /** The row's own table (the field itself, or a nested `table` column); `null` if the type no longer exists. */
      readonly table: TableShape | null;
      /** The rows above a nested row, outermost first (empty for a row of the field's own table). */
      readonly parents: readonly RowStep[];
    }
  | {
      readonly kind: 'field';
      readonly annotation: Annotation;
      readonly key: string;
      readonly field: SpecField | null;
    };

/**
 * Finds the reference's target; `null` = broken reference. The resolution follows
 * the data (does the target exist?); whether the target is still accepted is another question
 * (`isRefAccepted`).
 */
export function resolveRef(p: Project, ref: RefValue): ResolvedRef | null {
  const index = projectIndex(p);
  const annotation = index.annotations.get(ref.annotationId);
  if (!annotation) return null;
  if ('entryId' in ref) {
    const entry = index.entries.get(annotation.id)?.get(ref.entryId);
    return entry && annotation.type === null
      ? { kind: 'entry', annotation, entry }
      : null;
  }
  if (!('key' in ref)) return { kind: 'annotation', annotation };
  return resolveValueRef(p, annotation, ref);
}

/** Whether every step of `path` exists in the value, through objects (the check when the type is gone). */
function hasPath(value: JsonValue | undefined, path: readonly string[]): boolean {
  let at: JsonValue | undefined = value;
  for (const key of path) {
    if (!isRecord(at) || !Object.hasOwn(at, key)) return false;
    at = at[key];
  }
  return true;
}

/**
 * Row or field target (`key`, with or without `rowId`) in an annotation with values. A field target's `key` is the
 * dotted path through objects (`form.fieldName`); a row's is the top-level field's key (a table, or an object that
 * holds tables).
 */
function resolveValueRef(
  p: Project,
  annotation: Annotation,
  ref: RowRef | FieldRef,
): ResolvedRef | null {
  if (!annotation.values) return null;
  const type = typeOfAnnotation(p, annotation)?.type ?? null;
  const path = toPath(ref.key);
  const head = path[0] ?? ref.key;
  const top = type ? fieldOf(type, head) : null;
  if (type && !top) return null;
  if ('rowId' in ref) {
    if (top && top.type !== 'table' && top.type !== 'object') return null;
    // The row is searched in the whole tree of the field: `_id` is unique in it (`duplicate-row-id`).
    const found = findTableRow(annotation.values[ref.key], top, ref.rowId);
    if (!found) return null;
    const { row, index, table } = found;
    return {
      kind: 'row',
      annotation,
      key: ref.key,
      row,
      index,
      field: top,
      table,
      parents: parentSteps(found),
    };
  }
  const field = top && path.length > 1 ? columnAtPath([top], path) : top;
  if (type && !field) return null;
  if (!type && !hasPath(annotation.values, path)) return null;
  return { kind: 'field', annotation, key: ref.key, field };
}

/**
 * Text that represents the target to be written in a text field (`linkedRef`): the name of the
 * declaration, not the "Owner.Field" label of `refLabel`. Simple field: the value (non-empty
 * text; number and date become text); `table` row: the value of the `rowLabel` column; free
 * entry: the `key`. `null` if the target does not resolve or has no text.
 */
export function refTargetText(p: Project, ref: RefValue): string | null {
  const target = resolveRef(p, ref);
  if (!target) return null;
  const text = (value: JsonValue | undefined): string | null =>
    nonEmptyString(value) ? value : typeof value === 'number' ? String(value) : null;
  switch (target.kind) {
    case 'annotation':
      return target.annotation.type
        ? annotationRefLabel(p, target.annotation)
        : instanceLabel(p, target.annotation);
    case 'entry':
      return nonEmptyString(target.entry.key) ? target.entry.key : null;
    case 'row': {
      const rowLabel = target.table?.rowLabel;
      return rowLabel ? text(target.row[rowLabel]) : null;
    }
    case 'field':
      return text(
        getIn(meaningValues(p, target.annotation) ?? undefined, toPath(target.key)),
      );
  }
}

/** Label of the instance: `name`; if empty, the value of the type's `labelField`. */
export function instanceLabel(p: Project, a: Annotation): string | null {
  if (a.name) return a.name;
  const labelField = typeOfAnnotation(p, a)?.type.labelField;
  const value = labelField ? meaningValues(p, a)?.[labelField] : null;
  return nonEmptyString(value) ? value : null;
}

/** Longest `labelField` text an instance name carries; a longer one is cut with `…`. */
export const INSTANCE_LABEL_MAX = 40;

/**
 * The filled `labelField` of a component-typed annotation, trimmed and cut to `INSTANCE_LABEL_MAX`
 * characters with `…`; `null` for another annotation or an empty field. `typeFrom` is the project whose
 * specializations resolve the type (they do not change within a batch step).
 */
export function annotationInstanceLabel(
  p: Project,
  a: Annotation,
  typeFrom: Project = p,
): string | null {
  const resolved = typeOfAnnotation(typeFrom, a);
  if (a.values === null || resolved === null || resolved.type.component === undefined) {
    return null;
  }
  const key = resolved.type.labelField;
  const value = key ? meaningValues(p, a)?.[key] : null;
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') return null;
  return text.length > INSTANCE_LABEL_MAX
    ? `${text.slice(0, INSTANCE_LABEL_MAX - 1)}…`
    : text;
}

/**
 * What an unnamed marking that draws a component shows after its type name: the label of the first own
 * annotation whose type declares a component (the one `markingTypeName` names); `null` when it has none.
 */
export function markingInstanceLabel(p: Project, markingId: string): string | null {
  for (const annotation of projectIndex(p).annotationsByMarking.get(markingId) ?? []) {
    if (annotation.type === null || annotation.values === null) continue;
    if (typeOfAnnotation(p, annotation)?.type.component === undefined) continue;
    return annotationInstanceLabel(p, annotation);
  }
  return null;
}

/**
 * Label of the annotation in the references' text: `name`; otherwise the `labelField`;
 * otherwise the type name; on a free annotation with no name, `texts.untitled`.
 */
export function annotationRefLabel(
  p: Project,
  a: Annotation,
  texts: LabelTexts = DEFAULT_LABEL_TEXTS,
): string {
  return instanceLabel(p, a) ?? typeOfAnnotation(p, a)?.type.name ?? texts.untitled;
}

/** Text of the target, e.g.: `User.name`, `Contato.email`, `Contato.nome`. */
export function refLabel(
  p: Project,
  ref: RefValue,
  texts: LabelTexts = DEFAULT_LABEL_TEXTS,
): string {
  const target = resolveRef(p, ref);
  if (!target) return texts.broken;
  const owner = annotationRefLabel(p, target.annotation, texts);
  switch (target.kind) {
    case 'annotation':
      return owner;
    case 'entry':
      return `${owner}.${target.entry.key}`;
    case 'row': {
      const rowLabel = target.table?.rowLabel;
      const value = rowLabel ? target.row[rowLabel] : null;
      // Row with no label: position (1, 2…) in the table.
      return `${owner}.${nonEmptyString(value) ? value : `#${target.index + 1}`}`;
    }
    case 'field':
      return `${owner}.${target.field?.label ?? target.key}`;
  }
}

/**
 * `refLabel` for the screens: a nested row is named by the rows above it, `Owner.<outer row> › <row>` (decision 25 of
 * #4119); every other target is `refLabel`'s. `refLabel` itself keeps the row's own text (the MCP and the displays read it).
 */
export function refPathLabel(
  p: Project,
  ref: RefValue,
  texts: LabelTexts = DEFAULT_LABEL_TEXTS,
): string {
  const target = resolveRef(p, ref);
  if (target?.kind !== 'row' || target.parents.length === 0)
    return refLabel(p, ref, texts);
  const found = findTableRow(
    target.annotation.values?.[target.key],
    target.field?.type === 'table' ? target.field : null,
    target.row._id,
  );
  if (!found) return refLabel(p, ref, texts);
  return `${annotationRefLabel(p, target.annotation, texts)}.${rowPathText(found)}`;
}

const SIMPLE_TYPES: ReadonlySet<string> = new Set([
  'string',
  'number',
  'date',
  'enum',
  'color',
  'icon',
]);

/** The specialization of a reference's source annotation (resolves `accepts.annotations`). */
export interface AcceptContext {
  readonly specId: string;
  readonly spec: Spec;
}

/** Context of the source annotation; `null` if it is free or the specialization is not applied. */
export function acceptContextOf(
  p: Project,
  sourceAnnotationId: string,
): AcceptContext | null {
  const source = projectIndex(p).annotations.get(sourceAnnotationId);
  if (!source?.type) return null;
  const spec = getSpec(p, source.type.specId);
  return spec ? { specId: source.type.specId, spec } : null;
}

/**
 * Decides whether a whole annotation is an accepted target: typed, of the SAME specialization as
 * the source and of a type covered by `accepts.annotations`. The covered ids are resolved once.
 */
function annotationMatcher(
  accepts: SpecRefAccepts,
  context: AcceptContext | null,
): (a: Annotation) => boolean {
  if (!context || !accepts.annotations) return () => false;
  const covered = new Set(resolveTypeItems(context.spec, accepts.annotations));
  return (a) =>
    a.type !== null && a.type.specId === context.specId && covered.has(a.type.typeId);
}

/**
 * Types covered by `accepts.annotations`, in the order of the source annotation's specialization
 * (empty if `accepts` does not accept annotations or the source is free).
 */
export function acceptedAnnotationTypes(
  p: Project,
  sourceAnnotationId: string,
  accepts: SpecRefAccepts,
): SpecAnnotationType[] {
  const context = acceptContextOf(p, sourceAnnotationId);
  if (!context || !accepts.annotations) return [];
  const covered = new Set(resolveTypeItems(context.spec, accepts.annotations));
  return context.spec.layers
    .flatMap((layer) => layer.annotationTypes)
    .filter((type) => covered.has(type.id));
}

/**
 * `true` if the target exists and is accepted by `accepts`: a free entry with `free`, a `table`
 * row or simple field with one of the tags, or the whole annotation of a type in
 * `accepts.annotations`. Never the annotation itself.
 */
export function isRefAccepted(
  p: Project,
  sourceAnnotationId: string,
  accepts: SpecRefAccepts,
  ref: RefValue,
): boolean {
  if (ref.annotationId === sourceAnnotationId) return false;
  const target = resolveRef(p, ref);
  return (
    target !== null &&
    isTargetAccepted(target, accepts, acceptContextOf(p, sourceAnnotationId))
  );
}

/**
 * `true` if the already-resolved target is accepted by `accepts` (see `isRefAccepted`). `context`
 * is the source annotation's specialization (`acceptContextOf`); without it, no whole annotation
 * is accepted.
 */
export function isTargetAccepted(
  target: ResolvedRef,
  accepts: SpecRefAccepts,
  context: AcceptContext | null = null,
): boolean {
  switch (target.kind) {
    case 'annotation':
      return annotationMatcher(accepts, context)(target.annotation);
    case 'entry':
      return accepts.free === true;
    case 'row':
      return target.table !== null && sharesTag(target.table.tags, accepts.tags);
    case 'field':
      return (
        target.field !== null &&
        SIMPLE_TYPES.has(target.field.type) &&
        sharesTag(target.field.tags, accepts.tags)
      );
  }
}

/** `ref` field of the annotation's type; `null` if it does not exist. */
export function refFieldOf(
  p: Project,
  annotationId: string,
  key: string,
): Extract<SpecField, { type: 'ref' }> | null {
  const source =
    projectIndex(p).annotations.get(annotationId) ?? fail('not-found', annotationId);
  const type = typeOfAnnotation(p, source)?.type;
  const field = type ? columnAtPath(type.fields, toPath(key)) : null;
  return field?.type === 'ref' ? field : null;
}

/**
 * The table a row cell belongs to: the field's own (`tableKey` may be a dotted path to a table inside objects), or,
 * with `rowId`, the own table of that row at any level of the top-level field's tree.
 */
function tableOfRow(
  source: Annotation,
  tableKey: string,
  root: Extract<SpecColumn, { type: 'table' | 'object' }>,
  rowId: string | undefined,
): TableShape | null {
  if (rowId !== undefined) {
    return findTableRow(source.values?.[root.key], root, rowId)?.table ?? null;
  }
  const field = columnAtPath([root], toPath(tableKey));
  return field?.type === 'table' ? field : null;
}

/**
 * `ref` column of the table `tableKey` of the annotation's type; `null` if it does not exist. With `rowId`, the column
 * is looked up in the table of that row, at any level of the field's tree (a nested row's own columns).
 */
export function refColumnOf(
  p: Project,
  annotationId: string,
  tableKey: string,
  column: string,
  rowId?: string,
): SpecRefColumn | null {
  const source =
    projectIndex(p).annotations.get(annotationId) ?? fail('not-found', annotationId);
  const root = rowRootOf(p, source, tableKey);
  const table = root && tableOfRow(source, tableKey, root, rowId);
  const col = table && columnAtPath(table.columns, toPath(column));
  return col?.type === 'ref' ? col : null;
}

/** The top-level `table` or `object` field that `tableKey` (a key or a dotted path) starts from; `null` if none. */
function rowRootOf(
  p: Project,
  source: Annotation,
  tableKey: string,
): Extract<SpecColumn, { type: 'table' | 'object' }> | null {
  const type = typeOfAnnotation(p, source)?.type;
  const field = type ? fieldOf(type, toPath(tableKey)[0] ?? tableKey) : null;
  return field?.type === 'table' || field?.type === 'object' ? field : null;
}

export interface RefTarget {
  readonly ref: RefValue;
  /** Annotation that contains the target (to group and to show image › marking). */
  readonly annotation: Annotation;
  readonly label: string;
  /**
   * Why the target is accepted: the field's tags that the `ref` field accepts (table row or
   * simple field); empty for a free entry and for a whole annotation. It serves the picker's
   * filter.
   */
  readonly tags: readonly string[];
}

/** The tags of a field or table that the `ref` accepts. */
function acceptedTags(
  tags: readonly string[] | undefined,
  accepts: SpecRefAccepts,
): string[] {
  return (tags ?? []).filter((tag) => accepts.tags?.includes(tag));
}

type PushTarget = (
  ref: RefValue,
  annotation: Annotation,
  tags?: readonly string[],
) => void;

/** The rows of the tree of a top-level field as targets, each by the tags of its own table. */
function rowTargets(
  a: Annotation,
  key: string,
  shape: TreeShape,
  accepts: SpecRefAccepts,
  push: PushTarget,
): void {
  // Each row is a target by the tags of its own table: a nested table has its own (`formatVersion` 34).
  visitTableTree(a.values?.[key], shape, ({ row, table }) => {
    if (table === null || !sharesTag(table.tags, accepts.tags)) return;
    push(
      { annotationId: a.id, key, rowId: row._id },
      a,
      acceptedTags(table.tags, accepts),
    );
  });
}

/** The tagged simple subfields of an object (and of the objects in it) as targets, with the dotted path as the `key`. */
function subfieldTargets(
  a: Annotation,
  object: SpecObjectField,
  path: readonly string[],
  accepts: SpecRefAccepts,
  push: PushTarget,
): void {
  for (const inner of object.fields) {
    const here = [...path, inner.key];
    if (inner.type === 'object') subfieldTargets(a, inner, here, accepts, push);
    else if (SIMPLE_TYPES.has(inner.type) && sharesTag(inner.tags, accepts.tags)) {
      push(
        { annotationId: a.id, key: here.join('.') },
        a,
        acceptedTags(inner.tags, accepts),
      );
    }
  }
}

/** Field and row targets of a typed annotation, by the tags in `accepts.tags`. */
function fieldTargets(
  a: Annotation,
  type: SpecAnnotationType,
  accepts: SpecRefAccepts,
  push: PushTarget,
): void {
  if (!a.values) return;
  for (const f of type.fields) {
    if (f.type === 'table') {
      rowTargets(a, f.key, f, accepts, push);
    } else if (f.type === 'object') {
      subfieldTargets(a, f, [f.key], accepts, push);
      rowTargets(a, f.key, f, accepts, push);
    } else if (SIMPLE_TYPES.has(f.type) && sharesTag(f.tags, accepts.tags)) {
      push({ annotationId: a.id, key: f.key }, a, acceptedTags(f.tags, accepts));
    }
  }
}

/**
 * Targets accepted by `accepts`, in project order, never the source annotation: of each
 * annotation, the whole annotation (if the type is covered by `accepts.annotations`) and then the
 * fields and rows with an accepted tag.
 */
function targetsAccepted(
  p: Project,
  sourceAnnotationId: string,
  accepts: SpecRefAccepts,
  texts: LabelTexts,
): RefTarget[] {
  const targets: RefTarget[] = [];
  const push = (ref: RefValue, annotation: Annotation, tags: readonly string[] = []) =>
    targets.push({ ref, annotation, label: refLabel(p, ref, texts), tags });
  const wholeAccepted = annotationMatcher(
    accepts,
    acceptContextOf(p, sourceAnnotationId),
  );

  for (const a of p.annotations) {
    if (a.id === sourceAnnotationId) continue;
    if (a.type === null) {
      if (!accepts.free) continue;
      for (const entry of a.entries) push({ annotationId: a.id, entryId: entry.id }, a);
      continue;
    }
    if (wholeAccepted(a)) push({ annotationId: a.id }, a);
    const type = typeOfAnnotation(p, a)?.type;
    if (type) fieldTargets(a, type, accepts, push);
  }
  return targets;
}

/**
 * Targets accepted by the annotation's `ref` field `key`, in project order: on any
 * marking and image, never the annotation itself. Empty if the field is not `ref`.
 */
export function findRefTargets(
  p: Project,
  sourceAnnotationId: string,
  key: string,
  texts: LabelTexts = DEFAULT_LABEL_TEXTS,
): RefTarget[] {
  const field = refFieldOf(p, sourceAnnotationId, key);
  return field ? targetsAccepted(p, sourceAnnotationId, field.accepts, texts) : [];
}

/**
 * Targets accepted by the `ref` column `column` of the annotation's table `tableKey` (the same
 * `accepts` as a `ref` field); with `rowId`, of the table of that row, at any level. Empty if the column does not
 * exist or is not `ref`.
 */
export function findCellRefTargets(
  p: Project,
  sourceAnnotationId: string,
  tableKey: string,
  column: string,
  texts: LabelTexts = DEFAULT_LABEL_TEXTS,
  rowId?: string,
): RefTarget[] {
  const col = refColumnOf(p, sourceAnnotationId, tableKey, column, rowId);
  return col ? targetsAccepted(p, sourceAnnotationId, col.accepts, texts) : [];
}

export interface AnnotationRef {
  /** Key of the `ref` field, or of the `table` when the reference is in a cell. */
  readonly key: string;
  readonly ref: RefValue;
  /** Cell of a `ref` column: the row's `_id`, the column and its position (from 0). */
  readonly rowId?: string;
  readonly column?: string;
  readonly rowIndex?: number;
  /**
   * Cell of a nested row (`formatVersion` 34): the rows above it, outermost first, each with its position in its own
   * table and the column that holds the next table. `rowId`, `column` and `rowIndex` are the innermost row's.
   */
  readonly parents?: readonly RowStep[];
}

/** The cells of a row that can hold a reference: a `ref` column, and the `ref` inner fields of an object column. */
function refCells(
  column: SpecColumn,
  cell: JsonValue | undefined,
  path: readonly string[],
  found: { column: string; cell: JsonValue | undefined }[],
): void {
  if (column.type === 'ref') found.push({ column: path.join('.'), cell });
  else if (column.type === 'object' && isRecord(cell)) {
    for (const inner of column.fields) {
      refCells(inner, cell[inner.key], [...path, inner.key], found);
    }
  }
}

/** With the type gone: every cell in the reference shape, and the ones inside object cells (dotted path). */
function shapeRefCells(
  cell: JsonValue | undefined,
  path: readonly string[],
  found: { column: string; cell: JsonValue | undefined }[],
): void {
  if (parseRefValue(cell)) found.push({ column: path.join('.'), cell });
  else if (isRecord(cell)) {
    for (const [key, inner] of Object.entries(cell))
      shapeRefCells(inner, [...path, key], found);
  }
}

/** The references of the cells of a field's rows (a table, or an object that holds tables), at every level of its tree. */
function cellRefsOf(
  key: string,
  value: JsonValue | undefined,
  shape: TreeShape | null,
): AnnotationRef[] {
  const result: AnnotationRef[] = [];
  visitTableTree(value, shape, (r: TreeRow) => {
    const cells: { column: string; cell: JsonValue | undefined }[] = [];
    for (const [column, cell] of Object.entries(r.row)) {
      if (column === '_id') continue;
      // With the type known only a `ref` column holds a reference; with it gone, a cell in the reference shape counts.
      const declared = r.table?.columns.find((c) => c.key === column);
      if (r.table === null) shapeRefCells(cell, [column], cells);
      else if (declared) refCells(declared, cell, [column], cells);
    }
    const parents = parentSteps(r);
    for (const { column, cell } of cells) {
      const ref = parseRefValue(cell);
      if (!ref) continue;
      result.push({
        key,
        ref,
        rowId: r.row._id,
        column,
        rowIndex: r.index,
        ...(parents.length > 0 ? { parents } : {}),
      });
    }
  });
  return result;
}

/** The `ref` inner fields of an object (and of the objects in it), each with the dotted path as the `key`. */
function objectRefs(
  object: SpecObjectField,
  path: readonly string[],
  value: JsonValue | undefined,
): AnnotationRef[] {
  const record = isRecord(value) ? value : {};
  const result: AnnotationRef[] = [];
  for (const inner of object.fields) {
    const here = [...path, inner.key];
    if (inner.type === 'object')
      result.push(...objectRefs(inner, here, record[inner.key]));
    else if (inner.type === 'ref') {
      const ref = parseRefValue(record[inner.key]);
      if (ref) result.push({ key: here.join('.'), ref });
    }
  }
  return result;
}

/** With the type gone: a value in the reference shape, or the ones inside an object value, at their dotted path. */
function shapeRefs(key: string, value: JsonValue | undefined): AnnotationRef[] {
  const ref = parseRefValue(value);
  if (ref) return [{ key, ref }];
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([inner, v]) => shapeRefs(`${key}.${inner}`, v));
}

/**
 * References made by the annotation: the filled `ref` fields of the type, inside objects too (the `key` is then the
 * dotted path), and the filled cells of the tables' `ref` columns (the `column` is then the path from the row when
 * an object is in between). If the type no longer exists, any value (or cell) in the reference shape counts.
 */
export function refsOf(p: Project, a: Annotation): AnnotationRef[] {
  if (!a.values) return [];
  const values = a.values;
  const type = typeOfAnnotation(p, a)?.type;
  const result: AnnotationRef[] = [];
  const keys = type ? type.fields.map((f) => f.key) : Object.keys(values);
  for (const key of keys) {
    const field = type ? fieldOf(type, key) : null;
    if (type && !field) continue;
    if (field ? field.type === 'table' : Array.isArray(values[key])) {
      result.push(
        ...cellRefsOf(key, values[key], field?.type === 'table' ? field : null),
      );
    } else if (field?.type === 'object') {
      result.push(
        ...objectRefs(field, [key], values[key]),
        ...cellRefsOf(key, values[key], field),
      );
    } else if (!field) {
      result.push(...shapeRefs(key, values[key]));
    } else if (field.type === 'ref') {
      const ref = parseRefValue(values[key]);
      if (ref) result.push({ key, ref });
    }
  }
  return result;
}

/**
 * The reference's field as read in the text: `field`, or `table[2].column` in a cell, with the rows above a nested
 * row in between: `variations[1].options[2].value` (the positions count from 1).
 */
export function refPathText(
  r: Pick<AnnotationRef, 'key' | 'column' | 'rowIndex' | 'parents'>,
): string {
  if (r.column === undefined || r.rowIndex === undefined) return r.key;
  const above = (r.parents ?? []).map((s) => `[${s.rowIndex + 1}].${s.column}`).join('');
  return `${r.key}${above}[${r.rowIndex + 1}].${r.column}`;
}

export interface Backlink extends AnnotationRef {
  /** Annotation that makes the reference. */
  readonly source: Annotation;
}

/**
 * References received by the annotation (on any of its entries, rows or fields),
 * in project order. To group by target, use `ref.entryId`/`ref.rowId`/`ref.key`.
 */
export function getBacklinks(p: Project, annotationId: string): Backlink[] {
  return [...(backlinkIndex(p).get(annotationId) ?? [])];
}

/** References received per target, built once per project version. */
const backlinkIndex = memoByProject((p) => {
  const result = new Map<string, Backlink[]>();
  for (const source of p.annotations) {
    for (const r of refsOf(p, source)) {
      if (r.ref.annotationId === source.id) continue;
      const list = result.get(r.ref.annotationId);
      if (list) list.push({ ...r, source });
      else result.set(r.ref.annotationId, [{ ...r, source }]);
    }
  }
  return result;
});

/**
 * How many references valid in `before` become broken in `after`, counting only
 * the source annotations that still exist. It serves the deletion and removal
 * confirmations ("1 reference will break").
 */
export function countBrokenRefs(before: Project, after: Project): number {
  const existed = new Set(before.annotations.map((a) => a.id));
  let count = 0;
  for (const source of after.annotations) {
    if (!existed.has(source.id)) continue;
    for (const { ref } of refsOf(after, source)) {
      if (resolveRef(before, ref) && !resolveRef(after, ref)) count++;
    }
  }
  return count;
}

/** References the operation would break (0 if it fails). */
export function refsBrokenBy(p: Project, op: (p: Project) => Project): number {
  try {
    return countBrokenRefs(p, op(p));
  } catch (e) {
    if (e instanceof ModelError) return 0;
    throw e;
  }
}

export { isRecord };
